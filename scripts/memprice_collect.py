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

PAGES = [
    ("https://www.trendforce.com/price/dram/dram_spot", "현물가"),
    ("https://www.trendforce.com/price/flash/flash_spot", "현물가"),
    ("https://www.trendforce.com/price/dram/dram_contract", "고정거래가"),
    ("https://www.trendforce.com/price/flash/flash_contract", "고정거래가"),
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


def outline(page_html):
    """표마다 앞에 있는 글자(제목·Last Update)와 머리글을 보여준다 (페이지 구조 확인용)."""
    prev = 0
    for i, m in enumerate(TABLE.finditer(page_html)):
        ctx = text(page_html[prev:m.start()])[-160:]
        heads = [text(c[1]) for c in CELL.findall(ROW.findall(m.group(1))[0])] if ROW.search(m.group(1)) else []
        print(f"   [표 {i}] 앞: …{ctx!r}")
        print(f"          머리글: {heads} · 행 {len(ROW.findall(m.group(1)))}")
        prev = m.end()


def parse(page_html):
    """→ (updated 'YYYY-MM-DD' 또는 None, [dict(name, avg, high, low, change)])"""
    m = UPDATED.search(page_html)
    updated = f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}" if m else None
    items = []
    for table in TABLE.findall(page_html):
        cols = None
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
                    rank = 0 if "daily" in h else 1 if "session" in h else 2
                    if "high" in h and rank < hr:
                        high, hr = i, rank
                    if "low" in h and rank < lr:
                        low, lr = i, rank
                if avg > 0:
                    cols = (avg, high, low, chg)
                continue
            avg, high, low, chg = cols
            if len(cells) <= avg:
                continue
            name, price = cells[0].strip(), number(cells[avg])
            if not name or price is None or price <= 0:
                continue
            at = lambda i: number(cells[i]) if 0 <= i < len(cells) else None
            items.append({"name": name, "avg": price, "high": at(high), "low": at(low), "change": at(chg)})
    return updated, items


def alias(name):
    n = name.upper().replace(" ", "")
    if n.startswith("DDR4") and ("8GB" in n or "8G(" in n) and "16G" not in n:
        return "DDR4 8Gb"
    if n.startswith("DDR5") and ("16GB" in n or "16G(" in n):
        return "DDR5 16Gb"
    if "512GB" in n and "TLC" in n:
        return "NAND 512Gb TLC 웨이퍼"
    if "128GB" in n and "MLC" in n:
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
    for url, kind in PAGES:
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
        updated, items = parse(page)
        print(f"== {slug}: Last Update {updated}, 가격 {len(items)}개, HTML {len(page)}자")
        outline(page)
        if not items:
            problems.append(f"{slug}: 가격 표를 찾지 못함")
            continue
        date = updated or today
        key_date = contract_month(date) if kind == "고정거래가" else date
        used = set()
        for it in items:
            product = alias(it["name"])
            if product != it["name"] and product in used:
                product = it["name"]  # 같은 별칭은 표에서 먼저 나온 품목만
            used.add(product)
            print(f"   {key_date} {product!r:40} {it['avg']:>10g}  고 {fmt(it['high']):>8} 저 {fmt(it['low']):>8} 등락 {fmt(it['change'])}")
            rows[(key_date, product, kind)] = {
                "date": key_date, "product": product, "kind": kind, "price": fmt(it["avg"]),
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
            updated, items = parse(f.read())
        print("Last Update:", updated)
        for it in items:
            print(alias(it["name"]), it)
        return 0
    found, _ = collect(os.path.normpath(a.csv), a.dump)
    return 0 if found else 1


if __name__ == "__main__":
    sys.exit(main())
