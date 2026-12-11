// 화면과 무관한 계산: 기본 데이터 + 자동 수집값 + 직접 입력값 합치기, 품목별 최신값과 변화율, 기간 자르기
(function (root) {
  const MONTH_RE = /^\d{4}-\d{2}(-\d{2})?$/;
  const num = (v) => (v == null || v === '' ? null : isFinite(Number(v)) ? Number(v) : null);

  function normalize(r, origin) {
    const price = Number(r.price);
    const month = String(r.month || '').trim();
    const product = String(r.product || '').trim();
    const kind = String(r.kind || '').trim();
    if (!MONTH_RE.test(month) || !product || !kind || !isFinite(price) || price <= 0) return null;
    return {
      month, product, kind, price, origin,
      high: num(r.high), low: num(r.low), srcChangePct: num(r.changePct),
      source: r.source || r.note || '', id: r.id || null,
    };
  }

  /**
   * 기본값 → 자동 수집값 → 직접 입력값 순으로 덮어쓰며 합친다 (같은 월/날짜·품목·종류 기준). 날짜 오름차순.
   */
  function mergeSeries(base, mine, auto) {
    const byKey = new Map();
    const add = (r, origin) => {
      const row = normalize(r, origin);
      if (row) byKey.set(row.month + '|' + row.product + '|' + row.kind, row);
    };
    (base || []).forEach((r) => add(r, '조사'));
    (auto || []).forEach((r) => add(r, '자동'));
    (mine || []).forEach((r) => add(r, '직접 입력'));
    return [...byKey.values()].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  }

  /** 품목·종류별로 묶는다 (날짜 오름차순 유지). */
  function groupBy(series) {
    const groups = new Map();
    series.forEach((r) => {
      const k = r.product + '|' + r.kind;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    return groups;
  }

  /** 품목·종류별 가장 최근 값과 바로 앞 기록 대비 변화율(%, 소수 1자리). 앞 기록이 없으면 페이지가 준 등락률. */
  function latestBy(series) {
    return [...groupBy(series).values()].map((rs) => {
      const last = rs[rs.length - 1], prev = rs[rs.length - 2];
      return {
        product: last.product, kind: last.kind, month: last.month, price: last.price,
        prevMonth: prev ? prev.month : null,
        changePct: prev ? Math.round((last.price / prev.price - 1) * 1000) / 10
          : last.srcChangePct != null ? Math.round(last.srcChangePct * 10) / 10 : null,
        count: rs.length,
      };
    });
  }

  function parseMonth(m) {
    const s = String(m);
    return Date.parse(s.length === 7 ? s + '-01T00:00:00Z' : s + 'T00:00:00Z');
  }

  /** 마지막 기록 기준으로 최근 days일만. days 가 없으면 전체. 시작점 비교를 위해 기간 직전 값 하나를 base 로 돌려준다. */
  function sliceDays(rows, days) {
    if (!rows.length || !days) return { rows: rows.slice(), base: null };
    const end = parseMonth(rows[rows.length - 1].month), from = end - days * 864e5;
    const inRange = rows.filter((r) => parseMonth(r.month) >= from);
    const before = rows.filter((r) => parseMonth(r.month) < from);
    return { rows: inRange, base: before.length ? before[before.length - 1] : null };
  }

  function isValidEntry(r) { return normalize(r, 'x') !== null; }

  root.MemLogic = { mergeSeries, groupBy, latestBy, parseMonth, sliceDays, isValidEntry };
})(globalThis);
