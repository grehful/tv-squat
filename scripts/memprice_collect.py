#!/usr/bin/env python3
"""TrendForce DRAM/NAND 가격 페이지를 읽어 data/memprice/daily.csv 에 날짜별로 쌓는다.

GitHub Actions 가 평일마다 실행한다(.github/workflows/memprice-collect.yml).
앱(memprice-android)은 이 CSV 를 raw.githubusercontent.com 에서 받아 차트에 쓴다.

파싱 규칙은 앱의 TrendParser.java 와 같다: 열 위치가 아니라 머리글 글자
("Average", "Daily/Session High·Low", "Change")로 열을 찾고, 날짜는 "Last Update YYYY-MM-DD" 에서 읽는다.

  python3 scripts/memprice_collect.py                 # 받아서 CSV 갱신
  python3 scripts/memprice_collect.py --html a.html   # 저장된 HTML 로 파싱만 시험 (CSV 안 건드림)
"""
import argparse
import csv
import datetime as dt
import html as htmllib
import os
import re
import sys
import urllib.request

# 현물가·고정거래가 페이지는 같은 표들을 모두 담고 있어서 DRAM/NAND 페이지 하나씩만 받는다.
PAGES = [
    "https://www.trendforce.com/price/dram/dram_spot",
    "https://www.trendforce.com/price/flash/flash_spot",
]
FIELDS = ["date", "product", "kind", "price", "high", "low", "change_pct", "item", "source"]
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

TABLE = re.compile(r"<table\b[^>]*>(.*?)</table>", re.I | re.S)
ROW = re.compile(r"<tr\b[^>]*>(.*?)</tr>", re.I | re.S)
CELL = re.compile(r"<t([hd])\b[^>]*>(.*?)</t\1>", re.I | re.S)
TAG = re.compile(r"<[^>]+>")
UPDATED = re.compile(r"Last\s*Update[^0-9]{0,40}(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", re.I)
NUMBER = re.compile(r"[-+]?\d[\d,]*(?:\.\d+)?")


def text(s):
    return re.sub(r"\s+", " ", htmllib.unescape(TAG.sub(" ", s))).strip()


def number(s):
    m = NUMBER.search(s or "")
    if not m:
        return None
    try:
        return float(m.group().replace(",", ""))
    except ValueError:
        return None


TITLE = re.compile(r"((?:(?!(?:Price|Spot|Contract|Street)\b)[A-Z][A-Za-z0-9+/\-]*\s){1,4}(?:Spot|Contract|Street) Price)(\s*\((?:[12]H\s*)?([A-Z][a-z]{2})[^)]*\))?")
MONTHS = {m: i for i, m in enumerate(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}
SKIP_TITLES = ("SSD",)  # SSD 거리가·OEM 계약가는 품목 이름이 브랜드라 제외


def _date(m):
    return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"


def parse(page_html):
    """페이지의 가격 표들 → [dict(title, kind, updated, month, items=[dict(name, avg, high, low, change)])]

    표 바로 앞 글자에서 제목("DRAM Spot Price", "NAND Flash Contract Price (2H Oct)")과 Last Update 를 찾는다.
    제목에 Contract 가 있으면 고정거래가, Spot 이면 현물가. 고정거래가는 제목의 월(없으면 갱신일-10일)로 묶는다.
    """
    tables, prev = [], 0
    for tm in TABLE.finditer(page_html):
        ctx = text(page_html[prev:tm.start()])
        prev = tm.end()
        titles = list(TITLE.finditer(ctx))
        title_m = titles[-1] if titles else None
        title = title_m.group(1).strip() if title_m else ""
        ups = list(UPDATED.finditer(ctx))
        updated = _date(ups[-1]) if ups else None
        kind = "고정거래가" if "Contract" in title else "현물가" if "Spot" in title else None
        if not kind or any(s in title for s in SKIP_TITLES):
            continue
        month = None
        if kind == "고정거래가":
            mon = MONTHS.get(title_m.group(3)) if title_m and title_m.group(3) else None
            if mon and updated:
                y = int(updated[:4]) - (1 if mon > int(updated[5:7]) else 0)
                month = f"{y:04d}-{mon:02d}"
            elif updated:
                month = contract_month(updated)
        items = _items(tm.group(1))
        if items:
            tables.append({"title": title, "kind": kind, "updated": updated, "month": month, "items": items})
    return tables


def _items(table):
    items, cols = [], None
    for row in ROW.findall(table):
        cells = [text(c[1]) for c in CELL.findall(row)]
        if not cells:
            continue
        if cols is None:
            avg = high = low = chg = -1
            hr = lr = 99
            for i, h in enumerate(c.lower() for c in cells):
                if "change" in h:
                    chg = i if chg < 0 else chg
                    continue
                if "average" in h or h == "avg":
                    avg = i
                rank = 0 if ("daily" in h or "weekly" in h) else 1 if "session" in h else 2
                if "high" in h and rank < hr:
                    high, hr = i, rank
                if "low" in h and rank < lr:
                    low, lr = i, rank
            if avg <= 0:
                return []  # 값 없이 이름만 있는 표(유료 회원용 미리보기 등)
            cols = (avg, high, low, chg)
            continue
        avg, high, low, chg = cols
        if len(cells) <= avg:
            continue
        name, price = cells[0].strip(), number(cells[avg])
        if not name or price is None or price <= 0:
            continue
        at = lambda i: number(cells[i]) if 0 <= i < len(cells) else None  # noqa: E731
        items.append({"name": name, "avg": price, "high": at(high), "low": at(low), "change": at(chg)})
    return items


def alias(name, title=""):
    """앱의 기본 품목 이름으로 맞춘다. 칩은 Gb(비트), 모듈은 GB(바이트)로 구분. eTT(등외품)는 제외."""
    if "eTT" in name:
        return name
    if re.match(r"DDR4\s*8Gb\b", name):
        return "DDR4 8Gb"
    if re.match(r"DDR5\s*16Gb\b", name):
        return "DDR5 16Gb"
    if "Wafer" in title and re.search(r"512Gb\s*TLC|TLC\s*512Gb", name):
        return "NAND 512Gb TLC 웨이퍼"
    if "Wafer" not in title and "128Gb" in name and "MLC" in name:
        return "NAND 128Gb MLC"
    return name


def contract_month(date):
    """고정거래가는 월말~다음 달 초에 발표되므로 갱신일에서 10일을 뺀 달."""
    d = dt.date.fromisoformat(date) - dt.timedelta(days=10)
    return f"{d.year:04d}-{d.month:02d}"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html", "Accept-Language": "en-US,en;q=0.8"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def fmt(v):
    return "" if v is None else f"{v:g}"


def collect(csv_path, dump_dir=None):
    rows = {}
    if os.path.exists(csv_path):
        with open(csv_path, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                rows[(r["date"], r["product"], r["kind"])] = r
    before = len(rows)
    found, problems = 0, []
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat()  # TrendForce 기준 시간대
    for url in PAGES:
        slug = url.rsplit("/", 1)[-1]
        try:
            page = fetch(url)
        except Exception as e:  # noqa: BLE001 - 페이지 하나가 실패해도 나머지는 계속
            problems.append(f"{slug}: {type(e).__name__} {e}")
            continue
        if dump_dir:
            os.makedirs(dump_dir, exist_ok=True)
            with open(os.path.join(dump_dir, slug + ".html"), "w", encoding="utf-8") as f:
                f.write(page)
        tables = parse(page)
        print(f"== {slug}: 가격 표 {len(tables)}개, HTML {len(page)}자")
        if not tables:
            problems.append(f"{slug}: 가격 표를 찾지 못함")
            continue
        for tb in tables:
            key_date = tb["month"] if tb["kind"] == "고정거래가" else (tb["updated"] or today)
            if not key_date:
                problems.append(f"{slug}: '{tb['title']}' 날짜를 알 수 없음")
                continue
            print(f"-- {tb['title']} ({tb['kind']}) · Last Update {tb['updated']} → {key_date}")
            used = set()
            for it in tb["items"]:
                product = alias(it["name"], tb["title"])
                if product != it["name"] and product in used:
                    product = it["name"]
                used.add(product)
                print(f"   {product!r:42} {it['avg']:>10g}  고 {fmt(it['high']):>8} 저 {fmt(it['low']):>8} 등락 {fmt(it['change'])}")
                rows[(key_date, product, tb["kind"])] = {
                    "date": key_date, "product": product, "kind": tb["kind"], "price": fmt(it["avg"]),
                    "high": fmt(it["high"]), "low": fmt(it["low"]), "change_pct": fmt(it["change"]),
                    "item": it["name"], "source": url,
                }
                found += 1
    os.makedirs(os.path.dirname(csv_path) or ".", exist_ok=True)
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        for k in sorted(rows):
            w.writerow({fld: rows[k].get(fld, "") for fld in FIELDS})
    print(f"가격 {found}개 읽음, 새 행 {len(rows) - before}개, 전체 {len(rows)}행")
    for p in problems:
        print("문제:", p)
    return found, problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default=os.path.join(os.path.dirname(__file__), "..", "data", "memprice", "daily.csv"))
    ap.add_argument("--dump", help="받은 HTML 을 저장할 폴더 (문제 확인용)")
    ap.add_argument("--html", help="이 HTML 파일을 파싱만 해서 결과를 보여준다")
    a = ap.parse_args()
    if a.html:
        with open(a.html, encoding="utf-8") as f:
            for tb in parse(f.read()):
                print(tb["title"], tb["kind"], tb["updated"], tb["month"])
                for it in tb["items"]:
                    print("  ", alias(it["name"], tb["title"]), it)
        return 0
    found, _ = collect(os.path.normpath(a.csv), a.dump)
    return 0 if found else 1


if __name__ == "__main__":
    sys.exit(main())
