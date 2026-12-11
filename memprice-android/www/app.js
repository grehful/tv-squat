(function () {
  'use strict';
  const L = globalThis.MemLogic;
  const STORE_KEY = 'memprice.entries.v1';
  const PREF_KEY = 'memprice.prefs.v1';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CARDS = [
    ['DDR4 8Gb', '고정거래가', 'DDR4 8Gb 고정거래가'],
    ['NAND 128Gb MLC', '고정거래가', 'NAND 128Gb MLC 고정거래가'],
    ['DDR5 16Gb', '현물가', 'DDR5 16Gb 현물가'],
    ['NAND 512Gb TLC 웨이퍼', '현물가', 'NAND 512Gb TLC 웨이퍼 현물가'],
  ];

  // ---------- 저장 ----------
  const load = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  };
  const save = (key, v) => localStorage.setItem(key, JSON.stringify(v));
  let mine = load(STORE_KEY, []);
  const prefs = Object.assign({ kind: '고정거래가', scale: 'linear', hidden: {} }, load(PREF_KEY, {}));

  // ---------- 표시 형식 ----------
  const fmtPrice = (v) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: v >= 100 ? 0 : 2, maximumFractionDigits: v >= 100 ? 0 : 2 });
  const fmtMonth = (m) => {
    const s = String(m);
    return s.length === 7 ? s.slice(0, 4) + '년 ' + Number(s.slice(5, 7)) + '월' : s.slice(0, 4) + '.' + s.slice(5, 7) + '.' + s.slice(8, 10);
  };
  const fmtShortMonth = (t) => { const d = new Date(t); return String(d.getUTCFullYear()).slice(2) + '.' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
  const fmtChg = (v) => (v == null ? '비교값 없음' : (v > 0 ? '▲ +' : v < 0 ? '▼ ' : '') + v.toFixed(1) + '%');
  const el = (tag, attrs, text) => {
    const e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach((k) => (k === 'className' ? (e.className = attrs[k]) : e.setAttribute(k, attrs[k])));
    if (text != null) e.textContent = text;
    return e;
  };
  const svg = (tag, attrs) => { const e = document.createElementNS(SVG_NS, tag); Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k])); return e; };

  let series = [], latest = [];
  const findLatest = (p, k) => latest.find((r) => r.product === p && r.kind === k);
  const productsOf = (kind) => {
    const order = CARDS.map((c) => c[0]);
    const ps = [...new Set(series.filter((r) => r.kind === kind).map((r) => r.product))];
    return ps.sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || a.localeCompare(b));
  };
  const colorOf = (product) => {
    const all = [...new Set(series.map((r) => r.product))];
    const order = CARDS.map((c) => c[0]);
    all.sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || a.localeCompare(b));
    return 'var(--c' + (all.indexOf(product) % 5) + ')';
  };

  // ---------- 그리기 ----------
  function renderLede() {
    const p = document.getElementById('lede');
    const d = findLatest('DDR4 8Gb', '고정거래가'), n = findLatest('NAND 128Gb MLC', '고정거래가');
    p.replaceChildren();
    const part = (label, r) => {
      if (!r) return;
      p.append(label + ' 고정거래가는 ' + fmtMonth(r.month) + ' ', el('b', null, fmtPrice(r.price)));
      if (r.changePct != null) {
        p.append('(직전 집계 대비 ', el('b', { className: r.changePct > 0 ? 'up' : r.changePct < 0 ? 'down' : '' }, (r.changePct > 0 ? '+' : '') + r.changePct.toFixed(1) + '%'), ')');
      }
    };
    part('DRAM(DDR4 8Gb)', d);
    if (d && n) p.append(', ');
    part('NAND(128Gb MLC)', n);
    p.append('.');
  }

  function renderKpis() {
    const box = document.getElementById('kpis');
    box.replaceChildren(...CARDS.map(([product, kind, label]) => {
      const r = findLatest(product, kind);
      const card = el('div', { className: 'kpi' });
      card.append(el('div', { className: 'label' }, label));
      card.append(el('div', { className: 'value' }, r ? fmtPrice(r.price) : '—'));
      const sub = el('div', { className: 'sub' });
      if (r) {
        sub.append(fmtMonth(r.month) + ' · ');
        sub.append(el('span', { className: r.changePct > 0 ? 'up' : r.changePct < 0 ? 'down' : '' }, fmtChg(r.changePct)));
      } else sub.textContent = '기록 없음';
      card.append(sub);
      return card;
    }));
  }

  function renderChips() {
    const box = document.getElementById('product-chips');
    box.replaceChildren(...productsOf(prefs.kind).map((p) => {
      const b = el('button', { className: 'chip', type: 'button', 'aria-pressed': String(!prefs.hidden[p]) });
      b.style.setProperty('--sw', colorOf(p));
      b.append(el('i'), p);
      b.addEventListener('click', () => { prefs.hidden[p] = !prefs.hidden[p]; save(PREF_KEY, prefs); renderChips(); renderChart(); });
      return b;
    }));
  }

  function niceTicks(min, max, count) {
    const span = max - min, step0 = span / count, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
    const ticks = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
    return ticks;
  }

  function renderChart() {
    const box = document.getElementById('chart');
    box.replaceChildren();
    const groups = productsOf(prefs.kind).filter((p) => !prefs.hidden[p])
      .map((p) => ({ product: p, rs: series.filter((r) => r.kind === prefs.kind && r.product === p) }));
    const all = groups.flatMap((g) => g.rs);
    if (!all.length) { box.append(el('div', { className: 'empty' }, '표시할 가격이 없어요.')); return; }

    const W = Math.max(280, box.clientWidth), H = 280, m = { t: 14, r: 58, b: 26, l: 44 };
    const ts = all.map((r) => L.parseMonth(r.month));
    let t0 = Math.min(...ts), t1 = Math.max(...ts);
    if (t0 === t1) { t0 -= 15 * 864e5; t1 += 15 * 864e5; }
    const ps = all.map((r) => r.price);
    const log = prefs.scale === 'log';
    let yMin, yMax, yTicks;
    if (log) {
      yMin = Math.min(...ps) * 0.8; yMax = Math.max(...ps) * 1.2;
      yTicks = [0.5, 1, 2, 5, 10, 20, 50, 100, 200].filter((v) => v >= yMin && v <= yMax);
    } else {
      yMin = 0; yTicks = niceTicks(0, Math.max(...ps) * 1.08, 5); yMax = Math.max(yTicks[yTicks.length - 1], Math.max(...ps) * 1.08);
    }
    const x = (t) => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r);
    const y = log
      ? (v) => H - m.b - (Math.log(v) - Math.log(yMin)) / (Math.log(yMax) - Math.log(yMin)) * (H - m.t - m.b)
      : (v) => H - m.b - (v - yMin) / (yMax - yMin) * (H - m.t - m.b);

    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': prefs.kind + ' 가격 추이 선 차트' });
    yTicks.forEach((v) => {
      s.append(svg('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }));
      const tx = svg('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }); tx.textContent = '$' + v; s.append(tx);
    });
    // x축: 분기 단위 눈금, 폭에 맞춰 솎기
    const xt = [];
    const d0 = new Date(t0);
    for (let d = Date.UTC(d0.getUTCFullYear(), Math.floor(d0.getUTCMonth() / 3) * 3, 1); d <= t1; ) {
      if (d >= t0) xt.push(d);
      const n = new Date(d); d = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 3, 1);
    }
    const maxTicks = Math.max(2, Math.floor((W - m.l - m.r) / 52));
    const stride = Math.ceil(xt.length / maxTicks) || 1;
    xt.filter((_, i) => i % stride === 0).forEach((t) => {
      const tx = svg('text', { x: x(t), y: H - 6, 'text-anchor': 'middle' }); tx.textContent = fmtShortMonth(t); s.append(tx);
    });

    const pts = [], endLabels = [];
    groups.forEach((g) => {
      if (!g.rs.length) return;
      const c = colorOf(g.product);
      // 두 달 넘게 비어 있는 구간은 점선으로 (값이 있는 것처럼 보이지 않게)
      for (let i = 1; i < g.rs.length; i++) {
        const a = g.rs[i - 1], b2 = g.rs[i];
        const ta = L.parseMonth(a.month), tb = L.parseMonth(b2.month);
        const seg = svg('line', { x1: x(ta), y1: y(a.price), x2: x(tb), y2: y(b2.price), 'stroke-width': 2.2, 'stroke-linecap': 'round' });
        if (tb - ta > 62 * 864e5) { seg.setAttribute('stroke-dasharray', '3 5'); seg.setAttribute('stroke-width', 1.6); }
        seg.style.stroke = c; s.append(seg);
      }
      g.rs.forEach((r) => {
        const px = x(L.parseMonth(r.month)), py = y(r.price);
        const dot = svg('circle', { cx: px, cy: py, r: 3.2 }); dot.style.fill = c; s.append(dot);
        pts.push({ r, px, py });
      });
      const last = g.rs[g.rs.length - 1];
      endLabels.push({ x: x(L.parseMonth(last.month)) + 6, y: y(last.price) + 4, c, text: fmtPrice(last.price) });
    });
    // 끝값 라벨이 겹치지 않게 세로로 밀어낸다
    endLabels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < endLabels.length; i++) {
      if (endLabels[i].y - endLabels[i - 1].y < 13) endLabels[i].y = endLabels[i - 1].y + 13;
    }
    endLabels.forEach((e) => { const lbl = svg('text', { x: e.x, y: e.y }); lbl.style.fill = e.c; lbl.textContent = e.text; s.append(lbl); });
    const ring = svg('circle', { r: 7, fill: 'none', 'stroke-width': 1.5, visibility: 'hidden' }); ring.style.stroke = 'var(--fg)'; s.append(ring);
    box.append(s);

    const tip = el('div', { className: 'tip' }); tip.hidden = true; box.append(tip);
    const pick = (ev) => {
      const rect = s.getBoundingClientRect(), k = W / rect.width;
      const mx = (ev.clientX - rect.left) * k, my = (ev.clientY - rect.top) * k;
      let best = null, bd = Infinity;
      pts.forEach((p) => { const dd = Math.hypot(p.px - mx, (p.py - my) * 0.5); if (dd < bd) { bd = dd; best = p; } });
      if (!best || bd > 40) { tip.hidden = true; ring.setAttribute('visibility', 'hidden'); return; }
      ring.setAttribute('cx', best.px); ring.setAttribute('cy', best.py); ring.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('small', null, best.r.product + ' · ' + fmtMonth(best.r.month) + (best.r.origin === '직접 입력' ? ' · 직접 입력' : '')), el('b', null, fmtPrice(best.r.price)));
      tip.hidden = false;
      const sx = rect.width / W;
      tip.style.left = Math.min(Math.max(0, best.px * sx - tip.offsetWidth / 2), box.clientWidth - tip.offsetWidth) + 'px';
      tip.style.top = Math.max(0, best.py * sx - tip.offsetHeight - 10) + 'px';
    };
    s.addEventListener('pointerdown', pick);
    s.addEventListener('pointermove', pick);
  }

  function renderOutlook() {
    const tb = document.getElementById('outlook');
    const pct = (v) => (v > 0 ? '+' : '') + v;
    tb.replaceChildren(...(globalThis.MEM_OUTLOOK || []).map((r) => {
      const tr = el('tr');
      tr.append(el('td', null, r.period), el('td', null, r.item), el('td', { className: 'num' }, pct(r.low) + ' ~ ' + pct(r.high) + '%'));
      return tr;
    }));
  }

  function sourceCell(r) {
    const td = el('td');
    if (r.origin === '조사' && /^https?:\/\//.test(r.source)) {
      let host = r.source; try { host = new URL(r.source).hostname.replace(/^www\./, ''); } catch (e) { /* 그대로 */ }
      td.append(el('a', { href: r.source }, host));
    } else td.textContent = r.origin + (r.source && r.origin !== '조사' ? ' · ' + r.source : '');
    return td;
  }

  function renderAll() {
    const tb = document.getElementById('all');
    tb.replaceChildren(...series.slice().reverse().map((r) => {
      const tr = el('tr');
      tr.append(el('td', null, r.month), el('td', null, r.product), el('td', null, r.kind), el('td', { className: 'num' }, fmtPrice(r.price)), sourceCell(r));
      return tr;
    }));
    document.getElementById('asof').textContent = fmtMonth(globalThis.MEM_DATA_AS_OF || '');
  }

  function renderMine() {
    const tb = document.getElementById('mine');
    document.getElementById('mine-empty').hidden = mine.length > 0;
    const rows = mine.slice().sort((a, b) => (a.month < b.month ? 1 : -1));
    tb.replaceChildren(...rows.map((r) => {
      const tr = el('tr');
      const del = el('button', { className: 'btn small', type: 'button' }, '삭제');
      del.addEventListener('click', () => {
        mine = mine.filter((x) => x.id !== r.id); save(STORE_KEY, mine); refresh();
      });
      const td = el('td', { className: 'num' }); td.append(del);
      tr.append(el('td', null, r.month), el('td', null, r.product + ' · ' + r.kind), el('td', { className: 'num' }, fmtPrice(Number(r.price))), td);
      return tr;
    }));
    const dl = document.getElementById('products');
    dl.replaceChildren(...[...new Set(series.map((r) => r.product))].map((p) => el('option', { value: p })));
  }

  function syncSeg(id, attr, value) {
    document.querySelectorAll('#' + id + ' button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value)));
  }

  function refresh() {
    series = L.mergeSeries(globalThis.MEM_PRICES, mine);
    latest = L.latestBy(series);
    renderLede(); renderKpis(); syncSeg('kind-seg', 'data-kind', prefs.kind); syncSeg('scale-seg', 'data-scale', prefs.scale);
    renderChips(); renderChart(); renderOutlook(); renderAll(); renderMine();
  }

  // ---------- 이벤트 ----------
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    const t = b.getAttribute('data-tab');
    document.querySelectorAll('.tabs button').forEach((o) => o.setAttribute('aria-selected', String(o === b)));
    ['home', 'add', 'data'].forEach((n) => { document.getElementById('tab-' + n).hidden = n !== t; });
    if (t === 'home') renderChart();
    window.scrollTo(0, 0);
  }));
  document.querySelectorAll('#kind-seg button').forEach((b) => b.addEventListener('click', () => {
    prefs.kind = b.getAttribute('data-kind'); save(PREF_KEY, prefs); syncSeg('kind-seg', 'data-kind', prefs.kind); renderChips(); renderChart();
  }));
  document.querySelectorAll('#scale-seg button').forEach((b) => b.addEventListener('click', () => {
    prefs.scale = b.getAttribute('data-scale'); save(PREF_KEY, prefs); syncSeg('scale-seg', 'data-scale', prefs.scale); renderChart();
  }));

  const form = document.getElementById('add-form');
  const kindSel = form.querySelector('select[name="kind"]');
  const monthInput = form.querySelector('input[name="month"]');
  // 현물가는 날짜 단위, 고정거래가는 월 단위로 입력
  kindSel.addEventListener('change', () => { monthInput.type = kindSel.value === '현물가' ? 'date' : 'month'; monthInput.value = ''; });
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
    document.getElementById('msg-saved').hidden = !ok;
    document.getElementById('msg-invalid').hidden = ok;
    if (!ok) return;
    mine.push(row); save(STORE_KEY, mine);
    form.querySelector('input[name="price"]').value = '';
    form.querySelector('input[name="note"]').value = '';
    refresh();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderChart, 120); });

  refresh();
})();
