// 화면과 무관한 계산: 기본 데이터 + 직접 입력값 합치기, 품목별 최신값과 변화율
(function (root) {
  const MONTH_RE = /^\d{4}-\d{2}(-\d{2})?$/;

  function normalize(r, origin) {
    const price = Number(r.price);
    const month = String(r.month || '').trim();
    const product = String(r.product || '').trim();
    const kind = String(r.kind || '').trim();
    if (!MONTH_RE.test(month) || !product || !kind || !isFinite(price) || price <= 0) return null;
    return { month, product, kind, price, origin, source: r.source || r.note || '', id: r.id || null };
  }

  /** 기본값과 직접 입력값을 합친다. 같은 월·품목·종류는 직접 입력값이 이긴다. 월 오름차순. */
  function mergeSeries(base, mine) {
    const byKey = new Map();
    const add = (r, origin) => {
      const row = normalize(r, origin);
      if (row) byKey.set(row.month + '|' + row.product + '|' + row.kind, row);
    };
    (base || []).forEach((r) => add(r, '조사'));
    (mine || []).forEach((r) => add(r, '직접 입력'));
    return [...byKey.values()].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  }

  /** 품목·종류별 가장 최근 값과 바로 앞 집계값 대비 변화율(%, 소수 1자리). */
  function latestBy(series) {
    const groups = new Map();
    series.forEach((r) => {
      const k = r.product + '|' + r.kind;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    return [...groups.values()].map((rs) => {
      const last = rs[rs.length - 1], prev = rs[rs.length - 2];
      return {
        product: last.product, kind: last.kind, month: last.month, price: last.price,
        prevMonth: prev ? prev.month : null,
        changePct: prev ? Math.round((last.price / prev.price - 1) * 1000) / 10 : null,
      };
    });
  }

  function parseMonth(m) {
    const s = String(m);
    return Date.parse(s.length === 7 ? s + '-01T00:00:00Z' : s + 'T00:00:00Z');
  }

  function isValidEntry(r) { return normalize(r, 'x') !== null; }

  root.MemLogic = { mergeSeries, latestBy, parseMonth, isValidEntry };
})(globalThis);
