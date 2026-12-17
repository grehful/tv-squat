(function () {
  'use strict';
  const L = globalThis.MemLogic;
  const Native = globalThis.MemNative || null; // 안드로이드 앱 안에서만 있음
  const STORE_KEY = 'memprice.entries.v1';
  const PREF_KEY = 'memprice.prefs.v2';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ORDER = ['DDR4 8Gb', 'DDR5 16Gb', 'NAND 128Gb MLC', 'NAND 512Gb TLC 웨이퍼'];
  const STALE_MS = 6 * 3600 * 1000;

  // ---------- 저장 ----------
  const load = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  };
  const save = (key, v) => localStorage.setItem(key, JSON.stringify(v));
  let mine = load(STORE_KEY, []);
  const prefs = Object.assign({ list: 'all', scale: 'linear', days: {} }, load(PREF_KEY, {}));
  const savePrefs = () => save(PREF_KEY, prefs);
  const readAuto = () => { try { return Native ? JSON.parse(Native.rows()) : []; } catch (e) { return []; } };
  let auto = readAuto();

  // ---------- 표시 형식 ----------
  const fmtPrice = (v) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: v >= 100 ? 0 : 2, maximumFractionDigits: v >= 100 ? 0 : v < 10 ? 3 : 2 });
  const fmtDate = (m) => {
    const s = String(m);
    return s.length === 7 ? s.slice(0, 4) + '년 ' + Number(s.slice(5, 7)) + '월' : s.slice(0, 4) + '.' + s.slice(5, 7) + '.' + s.slice(8, 10);
  };
  const fmtAxis = (t, daily) => {
    const d = new Date(t);
    return daily ? (d.getUTCMonth() + 1) + '/' + d.getUTCDate() : String(d.getUTCFullYear()).slice(2) + '.' + String(d.getUTCMonth() + 1).padStart(2, '0');
  };
  const pctText = (v) => (v == null ? '—' : (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + Math.abs(v).toFixed(v != null && Math.abs(v) < 10 ? 2 : 1) + '%');
  const dirClass = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const dirColor = (v) => (v < 0 ? 'var(--down)' : v > 0 ? 'var(--up)' : 'var(--muted)');
  const el = (tag, attrs, text) => {
    const e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach((k) => (k === 'className' ? (e.className = attrs[k]) : e.setAttribute(k, attrs[k])));
    if (text != null) e.textContent = text;
    return e;
  };
  const svg = (tag, attrs) => { const e = document.createElementNS(SVG_NS, tag); Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k])); return e; };
  const $ = (id) => document.getElementById(id);

  // ---------- 데이터 ----------
  let series = [], groups = new Map(), latest = [];
  function recompute() {
    series = L.mergeSeries(globalThis.MEM_PRICES, mine, auto);
    groups = L.groupBy(series);
    latest = L.latestBy(series);
  }
  const keyOf = (product, kind) => product + '|' + kind;
  const sortedLatest = () => latest.slice().sort((a, b) =>
    ((ORDER.indexOf(a.product) + 1 || 99) - (ORDER.indexOf(b.product) + 1 || 99)) ||
    a.product.localeCompare(b.product) || (a.kind === '현물가' ? -1 : 1));

  // ---------- 수집 상태 ----------
  let refreshing = false;
  function renderSync(st) {
    const line = $('sync-line'), err = $('sync-err'), btn = $('refresh');
    if (!Native) {
      line.textContent = '미리보기: 일별 가격 받기는 안드로이드 앱에서만 동작해요';
      btn.hidden = true; err.hidden = true; return;
    }
    btn.disabled = refreshing;
    btn.textContent = refreshing ? '수집 중…' : '새로고침';
    if (refreshing) { line.textContent = '매일 쌓인 가격을 받는 중…'; return; }
    if (!st || !st.at) { line.textContent = '아직 받은 가격 기록이 없어요'; err.hidden = true; return; }
    const d = new Date(st.at);
    const when = (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    line.textContent = st.ok
      ? '동기화 ' + when + ' · 가격 기록 ' + st.found + '개' + (st.latest ? ' · 최신 현물가 ' + fmtDate(st.latest) : '')
      : '동기화 ' + when + ' · 실패';
    err.textContent = st.errors || '';
    err.hidden = !st.errors;
  }
  function startRefresh() {
    if (!Native || refreshing) return;
    refreshing = true; renderSync();
    Native.refresh();
  }
  window.onNativeRefresh = (st) => {
    refreshing = false;
    auto = readAuto();
    recompute(); render();
    renderSync(st);
  };

  // ---------- 목록 ----------
  function sparkline(rows) {
    const pts = rows.slice(-30);
    const s = svg('svg', { class: 'wspark', viewBox: '0 0 72 30', 'aria-hidden': 'true' });
    if (pts.length < 2) return s;
    const ps = pts.map((r) => r.price), lo = Math.min(...ps), hi = Math.max(...ps);
    const ts = pts.map((r) => L.parseMonth(r.month)), t0 = ts[0], t1 = ts[ts.length - 1];
    const x = (t) => 2 + (t - t0) / ((t1 - t0) || 1) * 68;
    const y = (v) => 27 - (v - lo) / ((hi - lo) || 1) * 24;
    const p = svg('path', { d: pts.map((r, i) => (i ? 'L' : 'M') + x(ts[i]).toFixed(1) + ',' + y(r.price).toFixed(1)).join(''), fill: 'none', 'stroke-width': 1.6, 'stroke-linejoin': 'round' });
    p.style.stroke = dirColor(ps[ps.length - 1] - ps[0]);
    s.append(p);
    return s;
  }

  function renderWatch() {
    const box = $('watch');
    const items = sortedLatest().filter((r) => prefs.list === 'all' || r.kind === prefs.list);
    if (!items.length) { box.replaceChildren(el('p', { className: 'note' }, '표시할 품목이 없어요.')); return; }
    box.replaceChildren(...items.map((r) => {
      const rows = groups.get(keyOf(r.product, r.kind)) || [];
      const row = el('div', { className: 'wrow', role: 'button', tabindex: '0' });
      const left = el('div');
      left.append(el('div', { className: 'wname' }, r.product));
      const sub = el('div', { className: 'wsub' });
      sub.append(el('span', { className: 'pill' }, r.kind === '현물가' ? '현물' : '고정'), fmtDate(r.month) + ' · 기록 ' + rows.length + '개');
      left.append(sub);
      const right = el('div', { className: 'wright' });
      right.append(el('div', { className: 'wprice' }, fmtPrice(r.price)), el('div', { className: 'wchg ' + dirClass(r.changePct) }, pctText(r.changePct)));
      row.append(left, sparkline(rows), right);
      const open = () => { location.hash = 'p=' + encodeURIComponent(keyOf(r.product, r.kind)); };
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
      return row;
    }));
  }

  // ---------- 상세 ----------
  let current = null; // 'product|kind'
  function defaultDays(rows) {
    const recent = L.sliceDays(rows, 90).rows.length;
    return recent >= 8 ? 90 : 0;
  }

  function renderDetail() {
    const rows = groups.get(current);
    if (!rows || !rows.length) { location.hash = ''; return; }
    const [product, kind] = current.split('|');
    const last = latest.find((r) => keyOf(r.product, r.kind) === current);
    $('d-name').textContent = product;
    $('d-kind').textContent = kind === '현물가' ? '현물가 · 그날 세션 평균 (USD)' : '고정거래가 · 월평균 계약가 (USD)';
    $('d-price').textContent = fmtPrice(last.price);
    const chg = $('d-chg');
    chg.className = 'dchg ' + dirClass(last.changePct);
    chg.textContent = last.changePct == null ? '비교할 이전 기록 없음'
      : pctText(last.changePct) + (last.prevMonth ? '  (' + fmtDate(last.prevMonth) + ' 대비 ' + (last.price - rows[rows.length - 2].price >= 0 ? '+' : '−') + fmtPrice(Math.abs(last.price - rows[rows.length - 2].price)) + ')' : '');
    $('d-date').textContent = fmtDate(last.month) + ' 기준' + (rows[rows.length - 1].origin ? ' · ' + rows[rows.length - 1].origin : '');

    if (prefs.days[current] == null) prefs.days[current] = defaultDays(rows);
    const days = prefs.days[current];
    document.querySelectorAll('#period-seg button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-days')) === days)));
    document.querySelectorAll('#scale-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-scale') === prefs.scale)));
    const cut = L.sliceDays(rows, days);
    renderChart(cut.rows, cut.base, kind);
    renderStats(cut.rows, cut.base, days);
    renderRows(rows);
  }

  function renderStats(rows, base, days) {
    const box = $('stats');
    if (!rows.length) { box.replaceChildren(); return; }
    const start = base || rows[0], end = rows[rows.length - 1];
    const highs = rows.map((r) => (r.high != null ? r.high : r.price)), lows = rows.map((r) => (r.low != null ? r.low : r.price));
    const hi = Math.max(...highs), lo = Math.min(...lows);
    const chg = Math.round((end.price / start.price - 1) * 1000) / 10;
    const stat = (k, v, cls) => { const d = el('div', { className: 'stat' }); d.append(el('div', { className: 'k' }, k), el('div', { className: 'v ' + (cls || '') }, v)); return d; };
    const label = days ? ({ 7: '1주', 30: '1개월', 90: '3개월', 365: '1년' })[days] : '전체 기간';
    box.replaceChildren(
      stat(label + ' 등락', rows.length > 1 || base ? pctText(chg) : '—', dirClass(chg)),
      stat('시작 (' + fmtDate(start.month) + ')', fmtPrice(start.price)),
      stat(label + ' 최고', fmtPrice(hi)),
      stat(label + ' 최저', fmtPrice(lo)),
    );
  }

  let rowLimit = 20;
  function renderRows(rows) {
    const tb = $('d-rows');
    const out = [];
    $('more').hidden = rows.length <= rowLimit;
    for (let i = rows.length - 1; i >= 0 && out.length < rowLimit; i--) {
      const r = rows[i], prev = rows[i - 1];
      const c = prev ? Math.round((r.price / prev.price - 1) * 1000) / 10 : null;
      const tr = el('tr');
      tr.append(el('td', null, fmtDate(r.month)), el('td', { className: 'num' }, fmtPrice(r.price)),
        el('td', { className: 'num' }, r.high != null ? fmtPrice(r.high) : '—'), el('td', { className: 'num' }, r.low != null ? fmtPrice(r.low) : '—'),
        el('td', { className: 'num ' + dirClass(c) }, pctText(c)));
      out.push(tr);
    }
    tb.replaceChildren(...out);
  }

  function niceTicks(min, max, count) {
    const span = max - min || Math.abs(max) || 1, step0 = span / count, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
    const ticks = [];
    for (let v = Math.floor(min / step) * step; v <= max + step * 1e-6; v += step) if (v >= min - step * 1e-6) ticks.push(+v.toFixed(6));
    return ticks;
  }

  function renderChart(rows, base, kind) {
    const box = $('chart');
    box.replaceChildren();
    const note = $('chart-note');
    if (!rows.length) { box.append(el('div', { className: 'empty' }, '이 기간에는 기록이 없어요.')); note.textContent = ''; return; }
    const daily = rows.some((r) => r.month.length > 7);
    const hasRange = rows.some((r) => r.high != null && r.low != null);
    note.textContent = (hasRange ? '세로 막대: 그날 고가~저가. ' : '') + (base ? '점선: 기간 시작 전 마지막 값.' : '') + (rows.length < 2 ? ' 기록이 하나뿐이에요.' : '');

    const W = Math.max(280, box.clientWidth), H = 260, m = { t: 12, r: 12, b: 24, l: 46 };
    const ts = rows.map((r) => L.parseMonth(r.month));
    let t0 = Math.min(...ts), t1 = Math.max(...ts);
    if (t0 === t1) { t0 -= 3 * 864e5; t1 += 3 * 864e5; }
    const vals = rows.flatMap((r) => [r.price, r.high, r.low].filter((v) => v != null)).concat(base ? [base.price] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.08 || hi * 0.05;
    lo = Math.max(lo - pad, prefs.scale === 'log' ? lo * 0.9 : 0); hi += pad;
    const log = prefs.scale === 'log' && lo > 0;
    const yTicks = log ? [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].filter((v) => v >= lo && v <= hi) : niceTicks(lo, hi, 4);
    const x = (t) => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r);
    const y = log ? (v) => H - m.b - (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) * (H - m.t - m.b)
      : (v) => H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b);
    const start = base || rows[0];
    const color = dirColor(rows[rows.length - 1].price - start.price);

    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': kind + ' 가격 차트' });
    const defs = svg('defs'); const grad = svg('linearGradient', { id: 'fillg', x1: 0, x2: 0, y1: 0, y2: 1 });
    const s1 = svg('stop', { offset: '0%', 'stop-opacity': 0.22 }); s1.style.stopColor = color;
    const s2 = svg('stop', { offset: '100%', 'stop-opacity': 0 }); s2.style.stopColor = color;
    grad.append(s1, s2); defs.append(grad); s.append(defs);
    yTicks.forEach((v) => {
      s.append(svg('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }));
      const tx = svg('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }); tx.textContent = '$' + (v >= 100 ? Math.round(v) : +v.toFixed(2)); s.append(tx);
    });
    const nT = Math.max(2, Math.min(5, Math.floor((W - m.l - m.r) / 70)));
    for (let i = 0; i < nT; i++) {
      const t = t0 + (t1 - t0) * (i / (nT - 1));
      const tx = svg('text', { x: x(t), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === nT - 1 ? 'end' : 'middle' });
      tx.textContent = fmtAxis(t, daily && (t1 - t0) < 400 * 864e5); s.append(tx);
    }
    if (base) {
      const bl = svg('line', { x1: m.l, x2: W - m.r, y1: y(base.price), y2: y(base.price), 'stroke-dasharray': '3 4', 'stroke-width': 1 });
      bl.style.stroke = 'var(--muted)'; s.append(bl);
    }
    if (hasRange && rows.length <= 160) {
      const bw = Math.max(1.5, Math.min(6, (W - m.l - m.r) / rows.length * 0.5));
      rows.forEach((r, i) => {
        if (r.high == null || r.low == null) return;
        const b = svg('line', { x1: x(ts[i]), x2: x(ts[i]), y1: y(r.high), y2: y(r.low), 'stroke-width': bw, 'stroke-linecap': 'round', opacity: 0.28 });
        b.style.stroke = color; s.append(b);
      });
    }
    let hasGap = false;
    const pathD = rows.map((r, i) => (i ? 'L' : 'M') + x(ts[i]).toFixed(1) + ',' + y(r.price).toFixed(1)).join('');
    if (rows.length > 1) {
      s.append(svg('path', { d: pathD + `L${x(ts[ts.length - 1]).toFixed(1)},${H - m.b}L${x(ts[0]).toFixed(1)},${H - m.b}Z`, fill: 'url(#fillg)' }));
      // 간격이 평소보다 훨씬 긴 구간(값이 없는 기간)은 점선으로
      const gaps = ts.slice(1).map((t, i) => t - ts[i]);
      const med = gaps.slice().sort((p, q) => p - q)[Math.floor(gaps.length / 2)];
      const gapMs = Math.max(62 * 864e5, med * 4);
      let run = 'M' + x(ts[0]).toFixed(1) + ',' + y(rows[0].price).toFixed(1);
      const flush = () => { const ln = svg('path', { d: run, fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round' }); ln.style.stroke = color; s.append(ln); };
      for (let i = 1; i < rows.length; i++) {
        const px = x(ts[i]).toFixed(1), py = y(rows[i].price).toFixed(1);
        if (ts[i] - ts[i - 1] > gapMs) {
          flush(); hasGap = true;
          const g = svg('line', { x1: x(ts[i - 1]), y1: y(rows[i - 1].price), x2: px, y2: py, 'stroke-width': 1.5, 'stroke-dasharray': '3 5' }); g.style.stroke = color; s.append(g);
          run = 'M' + px + ',' + py;
        } else run += 'L' + px + ',' + py;
      }
      flush();
    }
    if (rows.length <= 40) rows.forEach((r, i) => { const c = svg('circle', { cx: x(ts[i]), cy: y(r.price), r: rows.length <= 12 ? 3 : 2 }); c.style.fill = color; s.append(c); });
    if (hasGap) note.textContent += ' 점선: 값이 없는 기간.';
    const xh = svg('line', { class: 'xhair', y1: m.t, y2: H - m.b, visibility: 'hidden' }); s.append(xh);
    const dot = svg('circle', { r: 4.5, visibility: 'hidden', 'stroke-width': 2 }); dot.style.fill = 'var(--panel)'; dot.style.stroke = color; s.append(dot);
    box.append(s);

    const tip = el('div', { className: 'tip' }); tip.hidden = true; box.append(tip);
    const pick = (ev) => {
      const rect = s.getBoundingClientRect(), k = W / rect.width;
      const mx = (ev.clientX - rect.left) * k;
      let bi = 0, bd = Infinity;
      ts.forEach((t, i) => { const d = Math.abs(x(t) - mx); if (d < bd) { bd = d; bi = i; } });
      const r = rows[bi], px = x(ts[bi]), py = y(r.price);
      xh.setAttribute('x1', px); xh.setAttribute('x2', px); xh.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible');
      const prev = bi > 0 ? rows[bi - 1] : base;
      const c = prev ? Math.round((r.price / prev.price - 1) * 1000) / 10 : null;
      const lines = [el('small', null, fmtDate(r.month) + (r.origin !== '자동' ? ' · ' + r.origin : '')), el('b', null, fmtPrice(r.price))];
      if (c != null) lines.push(el('span', { className: dirClass(c) }, '  ' + pctText(c)));
      if (r.high != null && r.low != null) lines.push(el('small', null, '고 ' + fmtPrice(r.high) + ' · 저 ' + fmtPrice(r.low)));
      tip.replaceChildren(...lines); tip.hidden = false;
      const sx = rect.width / W;
      tip.style.left = Math.min(Math.max(0, px * sx - tip.offsetWidth / 2), box.clientWidth - tip.offsetWidth) + 'px';
      tip.style.top = '0px';
    };
    s.addEventListener('pointerdown', pick);
    s.addEventListener('pointermove', pick);
    s.addEventListener('pointerleave', () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
  }

  // ---------- 나머지 탭 ----------
  function renderOutlook() {
    const pct = (v) => (v > 0 ? '+' : '') + v;
    $('outlook').replaceChildren(...(globalThis.MEM_OUTLOOK || []).map((r) => {
      const tr = el('tr');
      tr.append(el('td', null, r.period), el('td', null, r.item), el('td', { className: 'num' }, pct(r.low) + ' ~ ' + pct(r.high) + '%'));
      return tr;
    }));
  }

  function sourceCell(r) {
    const td = el('td');
    if ((r.origin === '조사' || r.origin === '자동') && /^https?:\/\//.test(r.source)) {
      let host = r.source; try { const u = new URL(r.source); host = u.hostname.replace(/^www\./, '') + (r.origin === '자동' ? u.pathname.replace(/^.*\//, '/') : ''); } catch (e) { /* 그대로 */ }
      td.append(r.origin + ' · ', el('a', { href: r.source }, host));
    } else td.textContent = r.origin + (r.source ? ' · ' + r.source : '');
    return td;
  }

  function renderAll() {
    $('all').replaceChildren(...series.slice().reverse().slice(0, 400).map((r) => {
      const tr = el('tr');
      tr.append(el('td', null, r.month), el('td', null, r.product), el('td', null, r.kind), el('td', { className: 'num' }, fmtPrice(r.price)), sourceCell(r));
      return tr;
    }));
    $('asof').textContent = fmtDate(globalThis.MEM_DATA_AS_OF || '');
  }

  function renderMine() {
    $('mine-empty').hidden = mine.length > 0;
    const rows = mine.slice().sort((a, b) => (a.month < b.month ? 1 : -1));
    $('mine').replaceChildren(...rows.map((r) => {
      const tr = el('tr');
      const del = el('button', { className: 'btn small', type: 'button' }, '삭제');
      del.addEventListener('click', () => { mine = mine.filter((x) => x.id !== r.id); save(STORE_KEY, mine); recompute(); render(); });
      const td = el('td', { className: 'num' }); td.append(del);
      tr.append(el('td', null, r.month), el('td', null, r.product + ' · ' + r.kind), el('td', { className: 'num' }, fmtPrice(Number(r.price))), td);
      return tr;
    }));
    $('products').replaceChildren(...[...new Set(series.map((r) => r.product))].map((p) => el('option', { value: p })));
  }

  // ---------- 화면 전환 ----------
  let tab = 'home';
  function route() {
    const m = /^#p=(.+)$/.exec(location.hash);
    current = m ? decodeURIComponent(m[1]) : null;
    if (current && !groups.has(current)) current = null;
    if (current) tab = 'home';
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === tab)));
    $('tab-home').hidden = !(tab === 'home' && !current);
    $('tab-detail').hidden = !(tab === 'home' && current);
    $('tab-add').hidden = tab !== 'add';
    $('tab-data').hidden = tab !== 'data';
    if (current) renderDetail();
  }

  function render() {
    document.querySelectorAll('#kind-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-kind') === prefs.list)));
    renderWatch(); renderOutlook(); renderAll(); renderMine();
    route();
  }

  // ---------- 이벤트 ----------
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    tab = b.getAttribute('data-tab');
    if (location.hash) history.replaceState(null, '', location.pathname); // 상세 화면은 닫기
    route(); window.scrollTo(0, 0);
  }));
  window.addEventListener('hashchange', () => { rowLimit = 20; route(); window.scrollTo(0, 0); });
  $('back').addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = ''; });
  $('refresh').addEventListener('click', startRefresh);
  $('more').addEventListener('click', () => { rowLimit += 40; renderRows(groups.get(current) || []); });
  document.querySelectorAll('#kind-seg button').forEach((b) => b.addEventListener('click', () => { prefs.list = b.getAttribute('data-kind'); savePrefs(); render(); }));
  document.querySelectorAll('#period-seg button').forEach((b) => b.addEventListener('click', () => { prefs.days[current] = Number(b.getAttribute('data-days')); savePrefs(); renderDetail(); }));
  document.querySelectorAll('#scale-seg button').forEach((b) => b.addEventListener('click', () => { prefs.scale = b.getAttribute('data-scale'); savePrefs(); renderDetail(); }));

  const form = $('add-form');
  const kindSel = form.querySelector('select[name="kind"]');
  const dateInput = form.querySelector('input[name="month"]');
  // 현물가는 날짜 단위, 고정거래가는 월 단위로 입력
  const syncDateType = () => { dateInput.type = kindSel.value === '현물가' ? 'date' : 'month'; };
  kindSel.addEventListener('change', () => { syncDateType(); dateInput.value = ''; });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const row = {
      id: 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      month: String(f.get('month') || '').trim(),
      product: String(f.get('product') || '').trim(),
      kind: String(f.get('kind') || '').trim(),
      price: Number(f.get('price')),
      note: String(f.get('note') || '').trim(),
    };
    const ok = L.isValidEntry(row);
    $('msg-saved').hidden = !ok;
    $('msg-invalid').hidden = ok;
    if (!ok) return;
    mine.push(row); save(STORE_KEY, mine);
    form.querySelector('input[name="price"]').value = '';
    form.querySelector('input[name="note"]').value = '';
    recompute(); render();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (current) renderDetail(); }, 120); });

  // ---------- 시작 ----------
  recompute(); render();
  let st = null;
  try { st = Native ? JSON.parse(Native.status()) : null; } catch (e) { st = null; }
  renderSync(st);
  if (Native && (!st || !st.at || Date.now() - st.at > STALE_MS)) startRefresh();
})();
