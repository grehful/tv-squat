// 홈런 더비 — 폰에서 게임을 돌리고 TV로 미러링한다.
// 센서 입력은 폰에서 바로 들어오고 TV 화면만 늦게 보이므로,
// 판정할 때 스윙 시각에서 "TV 지연"을 빼서 사용자가 본 화면 기준으로 맞춘다.
import { contact, simulate, describe, wallR, WALL_H, FOUL_DEG } from "./physics.js";

const $ = (id) => document.getElementById(id);
const D2R = Math.PI / 180;
const rand = (a, b) => a + (b - a) * Math.random();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 설정 ----------
const DEF = { diff: 1, sens: 1, delay: 0, guide: 1, sound: 1, bgm: 2 };
const S = (() => {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem("hr-settings") || "{}") }; } catch { return { ...DEF }; }
})();
const save = () => { try { localStorage.setItem("hr-settings", JSON.stringify(S)); } catch {} };
const BALLS = 10;   // 한 사람이 치는 공 수
const FIRST_WAIT = 5.2; // 타석 시작 후 첫 투구 와인드업까지 (초). 마지막 3초는 카운트다운
const DIFF = [ // 구속(km/h) 범위, 변화구 비율
  { lo: 78, hi: 95, brk: 0.15 },
  { lo: 95, hi: 118, brk: 0.35 },
  { lo: 115, hi: 142, brk: 0.5 },
];
const SENS = [{ thr: 420, full: 1900 }, { thr: 280, full: 1300 }, { thr: 170, full: 850 }];
let best = 0;
try { best = +localStorage.getItem("hr-best") || 0; } catch {}

// ---------- 캔버스와 카메라 ----------
const cv = $("c"), ctx = cv.getContext("2d");
let W = 0, H = 0, DPR = 1, baseF = 1;
function resize() {
  DPR = Math.min(2, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // 세로 화면에서도 경기장이 보이도록 짧은 변 기준
  baseF = (0.5 * Math.min(H, W * 0.75)) / Math.tan(21 * D2R);
}
addEventListener("resize", resize);
resize();

const HOME_CAM = { x: 0, y: 1.85, z: -4.3 };
const HOME_LOOK = [0, 1.15, 18.44];
const cam = { x: 0, y: 1.85, z: -4.3, yaw: 0, pitch: 0, f: 1, zoom: 1, look: [...HOME_LOOK], cy: 1, sy: 0, cp: 1, sp: 0 };
function setCam() {
  const dx = cam.look[0] - cam.x, dy = cam.look[1] - cam.y, dz = cam.look[2] - cam.z;
  cam.yaw = Math.atan2(dx, dz);
  cam.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  cam.cy = Math.cos(cam.yaw); cam.sy = Math.sin(cam.yaw);
  cam.cp = Math.cos(cam.pitch); cam.sp = Math.sin(cam.pitch);
  cam.f = baseF * cam.zoom;
}
function toCam(p) {
  const dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z;
  const x1 = cam.cy * dx - cam.sy * dz, z1 = cam.sy * dx + cam.cy * dz;
  return [x1, cam.cp * dy - cam.sp * z1, cam.sp * dy + cam.cp * z1];
}
const proj = (c) => [W / 2 + (cam.f * c[0]) / c[2], H / 2 - (cam.f * c[1]) / c[2]];
function P(p) { const c = toCam(p); return c[2] > 0.15 ? [...proj(c), c[2]] : null; }
function clipNear(cs, n = 0.15) {
  const out = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i], b = cs[(i + 1) % cs.length], ai = a[2] >= n, bi = b[2] >= n;
    if (ai) out.push(a);
    if (ai !== bi) { const t = (n - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, n]); }
  }
  return out;
}
function poly(pts, fill) {
  const cs = clipNear(pts.map(toCam));
  if (cs.length < 3) return;
  ctx.beginPath();
  cs.forEach((c, i) => { const s = proj(c); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); });
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function seg(a, b, stroke, w) {
  let ca = toCam(a), cb = toCam(b);
  if (ca[2] < 0.15 && cb[2] < 0.15) return;
  if (ca[2] < 0.15 || cb[2] < 0.15) {
    const t = (0.15 - ca[2]) / (cb[2] - ca[2]);
    const m = [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, 0.15];
    if (ca[2] < 0.15) ca = m; else cb = m;
  }
  const s1 = proj(ca), s2 = proj(cb);
  ctx.beginPath(); ctx.moveTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]);
  ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke();
}
const onRay = (r, a, y = 0) => [r * Math.sin(a * D2R), y, r * Math.cos(a * D2R)];
const circle = (cx, cz, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + r * Math.sin((i / n) * 2 * Math.PI), 0, cz + r * Math.cos((i / n) * 2 * Math.PI)]);

// ---------- 경기장 데이터 (한 번만 만든다) ----------
const ANG = []; for (let a = -100; a <= 100; a += 4) ANG.push(a);
const FAIR = []; for (let a = -FOUL_DEG; a <= FOUL_DEG; a += 3) FAIR.push(a);
const dirtR = (a) => { const c = Math.cos(a * D2R), s = Math.sin(a * D2R); return 18.44 * c + Math.sqrt(784 - 18.44 * 18.44 * s * s); };
const STRIPES = [];
for (let r = 28; r < 125; r += 9) {
  const r2 = r + 9;
  STRIPES.push({
    pts: [...FAIR.map((a) => onRay(Math.min(r, wallR(a)), a)), ...FAIR.slice().reverse().map((a) => onRay(Math.min(r2, wallR(a)), a))],
    c: (r / 9) % 2 < 1 ? "#24803f" : "#2b9049",
  });
}
const CROWD_COLS = ["#c94a55", "#e8e2d0", "#3c64c8", "#e6b540", "#9aa6c8", "#5d3b7a", "#e07a3a", "#ffffff"];
const CROWD = Array.from({ length: 2600 }, () => {
  const a = rand(-100, 100), u = Math.random();
  return { p: onRay(wallR(a) + 2 + u * 42, a, WALL_H + 1 + u * 23), c: CROWD_COLS[(Math.random() * CROWD_COLS.length) | 0], fl: 0 };
});
const TOWERS = [-62, -24, 24, 62].map((a) => ({ base: onRay(wallR(a) + 50, a, 26), top: onRay(wallR(a) + 52, a, 52) }));
const STARS = Array.from({ length: 70 }, () => [Math.random(), Math.random() * 0.45, Math.random() * 1.2 + 0.3]);
const glow = (() => {
  const g = document.createElement("canvas"); g.width = g.height = 128;
  const c = g.getContext("2d"), gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,240,1)"); gr.addColorStop(0.15, "rgba(255,250,220,.7)");
  gr.addColorStop(0.45, "rgba(200,220,255,.18)"); gr.addColorStop(1, "rgba(200,220,255,0)");
  c.fillStyle = gr; c.fillRect(0, 0, 128, 128); return g;
})();

// ---------- 소리 (WebAudio로 직접 합성) ----------
const A = { ctx: null };
function audioInit() {
  if (A.ctx) { A.ctx.resume?.(); return; }
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  const ac = (A.ctx = new C());
  const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  A.noise = buf;
  A.master = ac.createGain(); A.master.gain.value = S.sound ? 0.9 : 0; A.master.connect(ac.destination);
  // 관중 소리(계속 깔리는 잡음)는 TV 지직거림처럼 들려서 넣지 않는다
}
function noise({ dur, type = "bandpass", freq = 1000, q = 1, gain = 0.5, at = 0, attack = 0.002 }) {
  if (!A.ctx) return;
  const ac = A.ctx, t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = A.noise; s.playbackRate.value = 0.7 + Math.random() * 0.6;
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(A.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  return f;
}
function tone({ f0, f1 = f0, dur, gain = 0.4, type = "sine", at = 0 }) {
  if (!A.ctx) return;
  const ac = A.ctx, t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(A.master); o.start(t); o.stop(t + dur + 0.05);
}
const SND = {
  whoosh() { const f = noise({ dur: 0.25, freq: 600, q: 2, gain: 0.25, attack: 0.08 }); f?.frequency.exponentialRampToValueAtTime(2400, A.ctx.currentTime + 0.2); },
  mitt() { noise({ dur: 0.07, type: "lowpass", freq: 900, gain: 0.6 }); tone({ f0: 180, f1: 90, dur: 0.08, gain: 0.3 }); },
  crack(q) {
    if (q === "perfect") {
      noise({ dur: 0.09, type: "highpass", freq: 1800, gain: 1 });
      tone({ f0: 1400, f1: 900, dur: 0.06, gain: 0.35, type: "triangle" });
      tone({ f0: 120, f1: 32, dur: 1.4, gain: 0.9 });                 // 묵직한 쿵
      noise({ dur: 1.6, type: "lowpass", freq: 260, gain: 0.5, attack: 0.01 });
      tone({ f0: 60, f1: 600, dur: 1.2, gain: 0.08, type: "sawtooth", at: 0.5 }); // 슬로우가 풀리며 차오르는 소리
    } else if (q === "good") {
      noise({ dur: 0.08, type: "highpass", freq: 1300, gain: 0.8 });
      tone({ f0: 900, f1: 600, dur: 0.06, gain: 0.25, type: "triangle" });
      tone({ f0: 110, f1: 60, dur: 0.18, gain: 0.4 });
    } else {
      noise({ dur: 0.09, type: "lowpass", freq: 700, gain: 0.7 });
      tone({ f0: 300, f1: 140, dur: 0.1, gain: 0.25, type: "square" });
    }
  },
  boom(at = 0) { noise({ dur: 0.9, type: "lowpass", freq: 320, gain: 0.55, at, attack: 0.005 }); tone({ f0: 80, f1: 35, dur: 0.6, gain: 0.35, at }); for (let i = 0; i < 10; i++) noise({ dur: 0.03, type: "highpass", freq: 3000, gain: 0.12, at: at + 0.25 + Math.random() * 0.6 }); },
  // 관중 소리는 없앴으므로 아무것도 하지 않는다 (부르는 곳은 그대로 둠)
  crowd() {},
  muffle() {},
  ooh() {},
};

// ---------- 배경음악 (bgm.mp3 가 같이 있을 때만) ----------
// 통째로 받아 blob 주소로 재생한다 (앱 WebView에서 스트리밍 요청이 꼬이지 않게)
const BGM = { el: null, cur: 0, duck: 1, on: false };
const BGM_VOL = [0, 0.25, 0.5];
(async () => {
  try {
    const r = await fetch("bgm.mp3");
    if (!r.ok) return;
    const el = new Audio(URL.createObjectURL(await r.blob()));
    el.loop = true; el.volume = 0;
    BGM.el = el;
    for (const e of document.querySelectorAll(".bgmRow")) e.hidden = false;
    if (BGM.on) bgmPlay();
  } catch {}
})();
function bgmPlay() { BGM.on = true; BGM.el?.play().catch(() => {}); }
function bgmStop() { BGM.on = false; BGM.el?.pause(); }
function bgmTick(dtR) {
  if (!BGM.el) return;
  const target = BGM_VOL[S.bgm] * BGM.duck;
  BGM.cur += (target - BGM.cur) * Math.min(1, dtR * 3);
  BGM.el.volume = clamp(BGM.cur, 0, 1);
}

// ---------- 게임 상태 ----------
const G = {
  state: "title", t0: 0, balls: 0, hr: 0, perf: 0, longest: 0, total: 0, n: 1, cur: 0, players: [],
  pitch: null, flight: null, swing: null, swung: false, result: null,
  gt: 0, scale: 1, slow: null, shake: 0, flash: 0, hrFlash: 0,
  parts: [], trail: [], hitAt: null, fwUntil: 0,
};
const now = () => performance.now();

// 한 사람당 공 10개. 여럿이면 차례로 치고, 홈런 수 → 홈런 비거리 합 순으로 순위를 정한다
const JERSEY = ["#1d2a5c", "#b3122e", "#1f7a46", "#c85a12"];
const PCOL = ["#ffd23f", "#ff7a8a", "#6fe39a", "#6cc8ff"];
const rec = () => ({ hr: G.hr, total: G.total, longest: G.longest, perf: G.perf });
const better = (a, b) => a.hr !== b.hr ? a.hr - b.hr : a.total - b.total; // >0 이면 a가 앞섬
function leader(upto) {
  let L = null, who = -1;
  for (let i = 0; i < upto; i++) if (G.players[i] && (!L || better(G.players[i], L) > 0)) { L = G.players[i]; who = i; }
  return { L, who };
}
function newGame(n = G.n || 1) {
  G.n = n; G.cur = 0; G.players = []; G.walkoff = false;
  startTurn();
}
function startTurn() {
  Object.assign(G, { balls: 0, hr: 0, perf: 0, longest: 0, total: 0, parts: [], slow: null, scale: 1, flight: null, pitch: null, result: null, swing: null });
  updHud(); show(null);
  if (G.n > 1) {
    const { L } = leader(G.cur);
    const sub = !L ? `공 ${BALLS}개 · 홈런을 많이 쳐서 기록을 세우세요` : G.cur === G.n - 1 ? `홈런 ${L.hr + 1}개면 바로 승리!` : `1위 기록: 홈런 ${L.hr}개 · ${L.total}m`;
    banner(`${G.cur + 1}P 타석`, sub, "", PCOL[G.cur]);
  } else banner("경기 시작", `공 ${BALLS}개 · 담장을 넘겨보세요`);
  G.first = true;   // 첫 공은 3·2·1 카운트다운이 끝난 뒤에 던진다
  toState("ready");
}
function turnOver() {
  G.players[G.cur] = rec();
  if (G.cur < G.n - 1) {
    const prev = G.cur; G.cur++;
    toState("turn");
    $("turnHead").textContent = `${prev + 1}P 타석 끝! 홈런 ${G.players[prev].hr}개 · ${G.players[prev].total}m`;
    $("turnRank").innerHTML = ranking(G.cur).map(rowHtml).join("");
    $("turnBig").textContent = `${G.cur + 1}P 차례`; $("turnBig").style.color = PCOL[G.cur];
    $("turnWho").textContent = `폰을 ${G.cur + 1}P에게 넘겨주세요. 손목 스트랩도 함께!`;
    const { L } = leader(G.cur);
    $("turnGoal").textContent = G.cur === G.n - 1
      ? `마지막 타자! 홈런 ${L.hr + 1}개면 바로 승리 · ${L.hr}개면 비거리 합 ${L.total}m를 넘겨야 해요`
      : `지금 1위: 홈런 ${L.hr}개 · 비거리 합 ${L.total}m`;
    $("turnGo").textContent = `${G.cur + 1}P 플레이 볼!`;
    show("turn");
  } else finish();
}
// 순위: [{i, hr, total, longest, perf, rank}]
function ranking(upto = G.n) {
  const rows = [];
  for (let i = 0; i < upto; i++) if (G.players[i]) rows.push({ i, ...G.players[i] });
  rows.sort((a, b) => better(b, a));
  rows.forEach((r, k) => (r.rank = k && better(rows[k - 1], r) === 0 ? rows[k - 1].rank : k + 1));
  return rows;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rowHtml = (r) => `<div class="rk"><b>${r.rank}위</b><span style="color:${PCOL[r.i]}">${r.i + 1}P</span><span>홈런 <b>${r.hr}</b>개</span><span>비거리 합 ${esc(r.total)}m</span><small>최장 ${r.longest ? r.longest + "m" : "-"}</small></div>`;
function toState(s) { G.state = s; G.t0 = now(); }

function startPitch() {
  const d = DIFF[S.diff], breaking = Math.random() < d.brk;
  let kind = "직구", kmh = rand(d.lo, d.hi), bx = 0, gy = 9.8;
  if (breaking) {
    const k = Math.random();
    if (k < 0.4) { kind = "커브"; kmh *= 0.82; bx = rand(2.5, 4) * (Math.random() < 0.5 ? -1 : 1); gy = 15; }
    else if (k < 0.75) { kind = "슬라이더"; kmh *= 0.9; bx = rand(4, 6) * -1; }
    else { kind = "체인지업"; kmh *= 0.8; gy = 12; }
  }
  const v = kmh / 3.6, x0 = -0.35, y0 = 1.95, z0 = 17.6;
  const xT = rand(-0.14, 0.14), yT = rand(0.62, 1.05), T = z0 / v;
  G.pitch = {
    kind, kmh, T, start: now(), arrive: now() + T * 1000,
    rel: null, // 스윙 판정이 끝난 시각(투구 후 초). 그 전에는 공이 포수에게 가지 않는다
    pos(t) {
      // 미러링 지연 때문에 스윙 감지가 늦게 들어오므로, 판정 전까지는 공을 홈플레이트
      // 바로 뒤(최대 25cm)에 붙잡아 둔다. 그래야 TV에서 공이 미트에 들어간 뒤 튀어 나가는 일이 없다.
      const HOLD = 0.25 / v, hold = (u) => T + HOLD * (1 - Math.exp(-(u - T) * 4));
      const rel = this.rel;
      let tt;
      if (t <= T || (rel != null && rel <= T)) tt = t;
      else if (rel == null || t < rel) tt = hold(t);
      else tt = hold(rel) + (t - rel) * 1.6;
      tt = Math.min(tt, T + 1.1 / v);
      const vx = (xT - x0 - 0.5 * bx * T * T) / T, vy = (yT - y0 + 0.5 * gy * T * T) / T;
      return [x0 + vx * tt + 0.5 * bx * tt * tt, y0 + vy * tt - 0.5 * gy * tt * tt, z0 - v * tt];
    },
  };
  G.swung = false; G.trail = [];
  G.balls++; updHud();
  $("pinfo").innerHTML = `<span>투구</span>${kind} ${Math.round(kmh)}km/h`;
}

// 스윙 입력 (센서 / 탭 / 키보드)
function swing(t, power, src) {
  if (G.state === "calib") return calibHit(t);
  if (!["ready", "windup", "pitch"].includes(G.state)) return;
  if (G.swing && G.swing.t < 0.3) return;
  G.swing = { at: now(), t: 0.03 };   // 감지가 스윙 정점 근처에서 되므로 살짝 진행된 곳에서 시작
  SND.whoosh();
  if (G.state !== "pitch" || G.swung) return;
  const seen = t - S.delay;                 // 사용자가 TV에서 본 시점으로 환산
  if (seen < G.pitch.start - 150) return;   // 투구 전 헛손질은 봐준다
  G.swung = true;
  const err = seen - G.pitch.arrive;
  const c = contact(err, power);
  c.err = err; c.src = src;
  if (c.quality === "miss") { G.result = { c, miss: true }; G.pitch.rel = (now() - G.pitch.start) / 1000; return; }
  hit(c);
}

function hit(c) {
  const sim = simulate(c.ev, c.launch, c.spray);
  const crossT = sim.pts.find((p) => Math.hypot(p.x, p.z) >= wallR(Math.atan2(p.x, p.z) / D2R))?.t ?? sim.hang;
  G.flight = { c, sim, t: 0, crossT, landed: false, landAt: 0, fw: false };
  G.trail = [];
  G.gt = 0;
  toState("flight");
  SND.crack(c.quality);
  const big = c.quality === "perfect" && sim.homer;
  navigator.vibrate?.(big ? [60, 40, 160] : c.quality === "weak" ? 25 : 45);
  G.flash = big ? 1 : c.quality === "perfect" ? 0.6 : 0.25;
  G.shake = big ? 22 : c.quality === "perfect" ? 10 : 4;
  sparks(c.quality === "perfect" ? 70 : 25);
  if (big) { G.slow = { t: 0 }; SND.muffle(true); BGM.duck = 0.12; }
  else if (c.quality !== "weak") SND.ooh();
}

function endPlay(text, sub, cls) {
  updHud();
  banner(text, sub, cls);
  toState("result");
}

function timingText(err) {
  const ms = Math.round(Math.abs(err));
  if (ms <= 35) return `타이밍 완벽 (${ms}ms)`;
  return err < 0 ? `${ms}ms 빨랐어요` : `${ms}ms 늦었어요`;
}

// ---------- 매 프레임 ----------
function update(t, dtR) {
  // 슬로우 모션: 거의 멈춤 → 느리게 → 원래 속도
  if (G.slow) {
    const s = (G.slow.t += dtR);
    G.scale = s < 0.45 ? 0.05 : s < 1.5 ? 0.2 : s < 2.1 ? 0.2 + ((s - 1.5) / 0.6) * 0.8 : 1;
    if (s >= 1.5 && !G.slow.unmuffled) { G.slow.unmuffled = true; SND.muffle(false); BGM.duck = 1; }
    if (s >= 2.1) { G.slow = null; G.scale = 1; }
  }
  const dt = dtR * G.scale;
  const el = (t - G.t0) / 1000;

  if (G.state === "ready" && el > (G.first ? FIRST_WAIT : 1.1)) { G.first = false; toState("windup"); }
  else if (G.state === "windup" && el > 0.95) { startPitch(); toState("pitch"); }
  else if (G.state === "pitch") {
    const p = G.pitch, pt = (t - p.start) / 1000;
    const b = p.pos(pt);
    G.trail.push(b); if (G.trail.length > 6) G.trail.shift();
    if (p.rel != null && pt > Math.max(p.T, p.rel) + 0.03 && !p.popped) { p.popped = true; SND.mitt(); }
    // 늦은 스윙까지 기다린 뒤 결과 처리
    if (t > p.arrive + S.delay + 260) {
      if (p.rel == null) p.rel = pt;
      if (G.result?.miss) {
        const err = G.result.c.err; G.result = null;
        navigator.vibrate?.(15);
        endPlay("헛스윙", timingText(err), "out");
      } else {
        endPlay("볼 넘김", "그냥 보내도 공 1개가 지나가요", "out");
      }
    }
  } else if (G.state === "flight") {
    const F = G.flight;
    F.t += dt;
    if (F.sim.homer && !F.fw && F.t >= F.crossT) { F.fw = true; homerFx(F); }
    if (!F.landed && F.t >= F.sim.hang) {
      F.landed = true; F.landAt = t;
      const { c, sim } = F;
      const d = Math.round(sim.dist);
      if (sim.homer) {
        G.hr++; if (c.quality === "perfect") G.perf++;
        G.longest = Math.max(G.longest, d); G.total += d;
        banner(d >= 135 ? "초대형 홈런!" : "홈런!", `${d}m · 타구 ${Math.round(c.ev * 3.6)}km/h · 발사각 ${Math.round(c.launch)}°`, "hr long");
        if (G.n > 1 && G.cur === G.n - 1 && G.hr > leader(G.cur).L.hr) {
          G.walkoff = true;
          banner("끝내기 홈런!", `${G.cur + 1}P 역전승 · ${d}m`, "hr long");
          G.fwUntil = now() + 6000; SND.crowd(0.85, 0.1);
        }
        updHud(); toState("result"); G.result = { hr: true };
      } else {
        endPlay(describe(c, sim), `${sim.foul ? "" : d + "m · "}${timingText(c.err)}`, "out");
      }
    }
  } else if (G.state === "result") {
    const wait = G.result?.hr ? 3.4 : 2.0;
    if (el > wait && !G.slow) {
      G.result = null; G.flight = null; G.pitch = null;
      if (G.balls >= BALLS || G.walkoff) turnOver(); else toState("ready");
    }
  }

  if (G.swing && !G.swing.hold) { G.swing.t += dt; if (G.swing.t > SWING_END) G.swing = null; }
  G.shake *= Math.exp(-dtR * 9); G.flash *= Math.exp(-dtR * 5); G.hrFlash = Math.max(0, G.hrFlash - dtR);
  if (G.fwUntil > t && Math.random() < dtR * 3.2) firework();
  for (const p of G.parts) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g ?? 0) * dt; p.vx *= Math.exp(-(p.drag ?? 0) * dt); p.vy *= Math.exp(-(p.drag ?? 0) * dt);
    if (p.rocket && p.life <= 0) burst(p.x, p.y, p.col);
  }
  G.parts = G.parts.filter((p) => p.life > 0);
  updCam(dtR);
  bgmTick(dtR);
}

function updCam(dtR) {
  let look = HOME_LOOK, zoom = 1;
  if (G.state === "flight" || (G.state === "result" && G.flight)) {
    const F = G.flight, b = ballAt(F);
    const d = Math.hypot(b[0] - cam.x, b[1] - cam.y, b[2] - cam.z);
    if (G.slow && G.slow.t < 0.9) { look = [0, 1.0, 6]; zoom = 1.55; }
    else { look = [b[0] * 0.92, Math.max(1, b[1] * 0.9), Math.max(8, b[2])]; zoom = clamp(d / 22, 1, 3.4); }
  }
  const k = 1 - Math.exp(-dtR * (G.slow ? 3 : 4.5));
  for (let i = 0; i < 3; i++) cam.look[i] += (look[i] - cam.look[i]) * k;
  cam.zoom += (zoom - cam.zoom) * k;
  setCam();
}

function ballAt(F) {
  const pts = F.sim.pts, t = Math.min(F.t, F.sim.hang);
  let i = 1; while (i < pts.length - 1 && pts[i].t < t) i++;
  const a = pts[i - 1], b = pts[i], u = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
  return [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u];
}

// ---------- 효과 ----------
function sparks(n) {
  const s = P([0, 0.95, 0.2]); if (!s) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(150, 900);
    G.parts.push({ x: s[0], y: s[1], vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, g: 900, drag: 2, life: rand(0.3, 0.8), max: 0.8, col: Math.random() < 0.5 ? "#fff6c8" : "#ffb030", r: rand(1.5, 3.5) });
  }
}
const FW_COLS = ["#ffd23f", "#ff4d5a", "#4dd2ff", "#a66bff", "#7dff8a", "#ffffff", "#ff8a3d"];
function firework() {
  const col = FW_COLS[(Math.random() * FW_COLS.length) | 0];
  G.parts.push({ rocket: true, x: rand(W * 0.1, W * 0.9), y: H * 0.62, vx: rand(-40, 40), vy: -rand(H * 0.8, H * 1.15), g: H * 0.9, life: rand(0.55, 0.8), max: 1, col, r: 2.5 });
}
function burst(x, y, col) {
  const n = 70 + ((Math.random() * 40) | 0), sp = rand(160, 320) * (H / 700);
  const col2 = FW_COLS[(Math.random() * FW_COLS.length) | 0];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.1, v = sp * rand(0.75, 1.05);
    G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 120, drag: 1.4, life: rand(1.1, 1.8), max: 1.8, col: i % 3 ? col : col2, r: rand(1.6, 2.8), tw: Math.random() < 0.3 });
  }
  if (S.sound) SND.boom();
}
function homerFx(F) {
  const big = F.c.quality === "perfect";
  G.fwUntil = now() + (big ? 4200 : 2600);
  G.hrFlash = 3.5;
  for (let i = 0; i < (big ? 5 : 3); i++) setTimeout(firework, i * 140);
  SND.crowd(big ? 0.75 : 0.5, 0.12);
  setTimeout(() => SND.crowd(0.05, 1.2), 3600);
  navigator.vibrate?.([30, 60, 30, 60, 90]);
}

// ---------- 그리기 ----------
function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.save();
  if (G.shake > 0.3) ctx.translate(rand(-G.shake, G.shake), rand(-G.shake, G.shake));
  const hz = H / 2 + cam.f * Math.tan(cam.pitch);
  // 하늘
  const sky = ctx.createLinearGradient(0, Math.min(hz, H) - H, 0, Math.max(hz, 0));
  sky.addColorStop(0, "#03061a"); sky.addColorStop(0.7, "#0d1642"); sky.addColorStop(1, "#27356e");
  ctx.fillStyle = sky; ctx.fillRect(-50, -50, W + 100, H + 100);
  ctx.fillStyle = "#cfd8ff";
  for (const [sx, sy, r] of STARS) { const y = sy * H + (hz - H / 2) * 0.3; if (y < hz - 40) { ctx.globalAlpha = 0.5; ctx.fillRect(sx * W, y, r, r); } }
  ctx.globalAlpha = 1;
  // 바닥 (파울 지역)
  poly([[-400, 0, -1.5], [400, 0, -1.5], [400, 0, 400], [-400, 0, 400]], "#1c6a35");
  // 관중석
  for (let i = 0; i < ANG.length - 1; i++) {
    const a0 = ANG[i], a1 = ANG[i + 1];
    const r0 = wallR(a0), r1 = wallR(a1);
    poly([onRay(r0, a0, WALL_H), onRay(r1, a1, WALL_H), onRay(r1 + 46, a1, WALL_H + 25), onRay(r0 + 46, a0, WALL_H + 25)], i % 2 ? "#141a3a" : "#171e42");
    poly([onRay(r0 + 46, a0, WALL_H + 25), onRay(r1 + 46, a1, WALL_H + 25), onRay(r1 + 48, a1, WALL_H + 29), onRay(r0 + 48, a0, WALL_H + 29)], "#0b1030");
  }
  const flashing = G.hrFlash > 0;
  for (const c of CROWD) {
    const s = P(c.p); if (!s || s[0] < -5 || s[0] > W + 5 || s[1] < -5 || s[1] > H + 5) continue;
    const sz = clamp((cam.f * 0.45) / s[2], 1, 3.2);
    if (flashing && Math.random() < 0.012) { ctx.fillStyle = "#fff"; ctx.fillRect(s[0] - sz, s[1] - sz, sz * 3, sz * 3); continue; }
    ctx.fillStyle = c.c; ctx.globalAlpha = 0.75; ctx.fillRect(s[0], s[1], sz, sz * 1.3);
  }
  ctx.globalAlpha = 1;
  // 조명탑
  for (const tw of TOWERS) {
    seg(tw.base, tw.top, "#2a3156", Math.max(1, cam.f * 0.9 / Math.max(1, toCam(tw.top)[2])));
    const s = P(tw.top); if (!s) continue;
    const g = (cam.f * 70) / s[2];
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(glow, s[0] - g / 2, s[1] - g / 2, g, g);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#fffbe8"; const w = (cam.f * 9) / s[2];
    ctx.fillRect(s[0] - w / 2, s[1] - w * 0.3, w, w * 0.6);
  }
  // 외야 잔디 줄무늬, 내야
  poly([[0, 0, 0], ...FAIR.map((a) => onRay(wallR(a), a))], "#24803f");
  for (const s of STRIPES) poly(s.pts, s.c);
  poly([[0, 0, 0], ...FAIR.map((a) => onRay(dirtR(a), a))], "#b0703f");
  poly([[0, 0, 3.2], [16.2, 0, 19.4], [0, 0, 35.6], [-16.2, 0, 19.4]], "#2e9450");
  poly(circle(0, 18.44, 2.75), "#b97a47");
  poly(circle(0, 0, 4), "#b0703f");
  poly([[-0.3, 0.01, 18.3], [0.3, 0.01, 18.3], [0.3, 0.01, 18.45], [-0.3, 0.01, 18.45]], "#f2f2f2");
  // 파울라인, 베이스, 타석
  for (const a of [-FOUL_DEG, FOUL_DEG]) seg([0, 0.01, 0], onRay(wallR(a), a, 0.01), "#f4f4f4", 2);
  for (const [x, z] of [[19.4, 19.4], [0, 38.8], [-19.4, 19.4]]) poly([[x - 0.2, 0.05, z - 0.2], [x + 0.2, 0.05, z - 0.2], [x + 0.2, 0.05, z + 0.2], [x - 0.2, 0.05, z + 0.2]], "#fff");
  for (const sx of [-1, 1]) {
    const x0 = sx * 0.36, x1 = sx * 1.55, b = [[x0, 0.01, -0.9], [x1, 0.01, -0.9], [x1, 0.01, 0.9], [x0, 0.01, 0.9]];
    for (let i = 0; i < 4; i++) seg(b[i], b[(i + 1) % 4], "rgba(255,255,255,.75)", 1.5);
  }
  poly([[-0.216, 0.02, 0.216], [0.216, 0.02, 0.216], [0.216, 0.02, 0], [0, 0.02, -0.216], [-0.216, 0.02, 0]], "#fafafa");
  // 펜스
  for (let i = 0; i < ANG.length - 1; i++) {
    const a0 = ANG[i], a1 = ANG[i + 1], r0 = wallR(a0), r1 = wallR(a1);
    poly([onRay(r0, a0), onRay(r1, a1), onRay(r1, a1, WALL_H), onRay(r0, a0, WALL_H)], i % 2 ? "#0f4a5e" : "#11536a");
    seg(onRay(r0, a0, WALL_H), onRay(r1, a1, WALL_H), "#ffd23f", 2);
  }
  for (const a of [-FOUL_DEG, FOUL_DEG]) seg(onRay(wallR(a), a), onRay(wallR(a), a, 18), "#ffd23f", 3);
  for (const [a, txt] of [[0, "122"], [-27, "110"], [27, "110"], [-43, "99"], [43, "99"]]) {
    const s = P(onRay(wallR(a) - 0.2, a, WALL_H * 0.55)); if (!s) continue;
    const fs = clamp((cam.f * 1.6) / s[2], 6, 60);
    ctx.font = `${fs}px "Black Han Sans",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#e8f1ff"; ctx.fillText(txt, s[0], s[1]);
  }
  // 스트라이크 존과 타이밍 가이드
  if (G.state === "pitch" || G.state === "windup") {
    const z = [[-0.22, 0.5, 0], [0.22, 0.5, 0], [0.22, 1.12, 0], [-0.22, 1.12, 0]];
    for (let i = 0; i < 4; i++) seg(z[i], z[(i + 1) % 4], "rgba(255,255,255,.35)", 1.5);
    if (S.guide && G.state === "pitch") {
      const rem = (G.pitch.arrive - now()) / 1000;
      if (rem > -0.05) {
        const s = P([0, 0.85, 0]);
        if (s) {
          const r = 14 + Math.max(0, rem) * 260;
          ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, Math.PI * 2);
          ctx.strokeStyle = rem < 0.06 ? "rgba(255,210,63,.95)" : "rgba(255,210,63,.45)"; ctx.lineWidth = rem < 0.06 ? 5 : 2.5; ctx.stroke();
        }
      }
    }
  }
  const cut = cam.zoom > 1.7 && !G.slow;   // 멀리 줌할 때는 중계 화면처럼 선수를 뺀다
  if (!cut) drawPitcher();
  // 공
  let ball = null;
  if (G.pitch && !G.flight && (G.state === "pitch" || G.state === "result")) {
    const p = G.pitch, pt = (now() - p.start) / 1000;
    if (G.state === "pitch" || pt < (p.rel ?? 0) + 0.5) ball = p.pos(Math.max(0, pt));
  }
  else if (G.flight && (G.state === "flight" || G.state === "result")) ball = ballAt(G.flight);
  if (ball && G.flight && G.state !== "pitch") { G.trail.push(ball); if (G.trail.length > 18) G.trail.shift(); }
  if (ball) {
    const sh = P([ball[0], 0.01, ball[2]]);
    if (sh && ball[1] < 40) {
      const r = Math.max(1.5, (cam.f * 0.06) / sh[2]);
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(sh[0], sh[1], r * 1.4, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (!cut) drawBatter();
  if (ball) {
    // 꼬리
    ctx.lineCap = "round";
    for (let i = 1; i < G.trail.length; i++) {
      const a = P(G.trail[i - 1]), b = P(G.trail[i]); if (!a || !b) continue;
      ctx.strokeStyle = `rgba(255,255,255,${(i / G.trail.length) * 0.45})`;
      ctx.lineWidth = Math.max(1, (cam.f * 0.05) / b[2]) * (i / G.trail.length);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    const s = P(ball);
    if (s) {
      const r = Math.max(2.2, (cam.f * 0.037) / s[2]);
      if (G.flight) { ctx.globalCompositeOperation = "lighter"; const g = r * 9; ctx.globalAlpha = 0.5; ctx.drawImage(glow, s[0] - g / 2, s[1] - g / 2, g, g); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
      const gr = ctx.createRadialGradient(s[0] - r * 0.35, s[1] - r * 0.35, r * 0.1, s[0], s[1], r);
      gr.addColorStop(0, "#ffffff"); gr.addColorStop(1, "#cfcfc4");
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, Math.PI * 2); ctx.fill();
      if (r > 5) { ctx.strokeStyle = "#d33"; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.arc(s[0] - r * 0.9, s[1], r * 0.7, -0.9, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(s[0] + r * 0.9, s[1], r * 0.7, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke(); }
    }
  }
  // 파티클 (불꽃, 스파크)
  ctx.globalCompositeOperation = "lighter";
  for (const p of G.parts) {
    const a = clamp(p.life / (p.max * 0.6), 0, 1) * (p.tw ? 0.5 + 0.5 * Math.sin(p.life * 40) : 1);
    ctx.globalAlpha = a; ctx.fillStyle = p.col;
    if (p.rocket) { ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 10); continue; }
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  ctx.restore();
  // 첫 공 카운트다운
  if (G.state === "ready" && G.first) {
    const rem = FIRST_WAIT - (now() - G.t0) / 1000;
    if (rem <= 3.2 && rem > 0) {
      const n = Math.ceil(Math.min(rem, 3)), f = rem - Math.floor(rem);
      const txt = rem > 3 ? "" : String(n);
      ctx.save(); ctx.translate(W / 2, H * 0.42);
      const sc = 0.8 + 0.35 * f; ctx.scale(sc, sc); ctx.globalAlpha = Math.min(1, f * 3);
      ctx.font = `${Math.round(Math.min(W, H * 1.6) * 0.16)}px "Black Han Sans",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 12; ctx.strokeStyle = "rgba(5,9,26,.8)"; ctx.strokeText(txt, 0, 0);
      ctx.fillStyle = "#fff"; ctx.fillText(txt, 0, 0);
      ctx.restore();
      ctx.save(); ctx.font = `700 ${Math.round(Math.min(W, H * 1.6) * 0.03)}px "Noto Sans KR",sans-serif`; ctx.textAlign = "center";
      ctx.fillStyle = "#ffd23f"; ctx.strokeStyle = "rgba(5,9,26,.8)"; ctx.lineWidth = 5;
      ctx.strokeText("배트를 잡고 준비하세요", W / 2, H * 0.6); ctx.fillText("배트를 잡고 준비하세요", W / 2, H * 0.6); ctx.restore();
    }
  }
  // 슬로우 모션 연출: 집중선 + 가장자리 어둡게 + 색 바랜 테두리
  if (G.slow) {
    const s = P([0, 0.95, 0.3]) || [W / 2, H * 0.7];
    const k = G.slow.t < 1.5 ? 1 : clamp(1 - (G.slow.t - 1.5) / 0.6, 0, 1);
    ctx.save(); ctx.globalAlpha = 0.55 * k; ctx.strokeStyle = "#fff";
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + Math.sin(i * 7.3) * 0.05, r0 = Math.min(W, H) * (0.18 + (i % 5) * 0.04), r1 = Math.max(W, H);
      ctx.lineWidth = 1 + (i % 3);
      ctx.beginPath(); ctx.moveTo(s[0] + Math.cos(a) * r0, s[1] + Math.sin(a) * r0); ctx.lineTo(s[0] + Math.cos(a) * r1, s[1] + Math.sin(a) * r1); ctx.stroke();
    }
    ctx.restore();
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, `rgba(0,0,0,${0.75 * k})`);
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    if (G.slow.t < 1.6) {
      const pop = Math.min(1, G.slow.t / 0.12);
      ctx.save(); ctx.translate(W / 2, H * 0.3); ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop); ctx.rotate(-0.06);
      ctx.font = `${Math.round(Math.min(W, H * 1.6) * 0.11)}px "Black Han Sans",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 10; ctx.strokeStyle = "#a3300a"; ctx.strokeText("딱!! 퍼펙트", 0, 0);
      ctx.fillStyle = "#ffd23f"; ctx.fillText("딱!! 퍼펙트", 0, 0);
      ctx.restore();
    }
  }
  if (G.flash > 0.02) { ctx.fillStyle = `rgba(255,255,245,${G.flash})`; ctx.fillRect(0, 0, W, H); }
}

// 투수 (정면)
function drawPitcher() {
  const s = P([0, 0, 18.44]); if (!s) return;
  const k = cam.f / s[2];
  let wind = 0, arm = 0;
  if (G.state === "windup") wind = Math.sin(clamp((now() - G.t0) / 950, 0, 1) * Math.PI * 0.5);
  if (G.state === "pitch") { const pt = (now() - G.pitch.start) / 1000; arm = clamp(pt / 0.25, 0, 1); }
  ctx.save(); ctx.translate(s[0], s[1]); ctx.scale(k, k);
  ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(0, 0, 0.5, 0.12, 0, 0, Math.PI * 2); ctx.fill();
  drawLeg([-0.11, -0.99], [-0.17, -0.06], 1, "#1d2a5c", -1);                                       // 축발
  drawLeg([0.11, -0.99 - wind * 0.05], [0.17 + wind * 0.05, -0.06 - wind * 0.55], -1, "#1d2a5c", 1); // 드는 다리
  ctx.fillStyle = "#1d2a5c"; ctx.fillRect(-0.25, -0.98, 0.5, 0.08);
  ctx.fillStyle = "#eef1f8"; ctx.beginPath(); ctx.roundRect(-0.27, -1.55, 0.54, 0.6, 0.08); ctx.fill();
  ctx.save(); ctx.scale(0.01, 0.01); ctx.fillStyle = "#c8102e"; ctx.font = "bold 20px sans-serif"; ctx.textAlign = "center"; ctx.fillText("18", 0, -120); ctx.restore();
  // 팔
  ctx.strokeStyle = "#eef1f8"; ctx.lineWidth = 0.12; ctx.lineCap = "round";
  const hand = arm > 0 ? [-0.3 + arm * 0.6, -1.9 + arm * 0.85] : [-0.25 - wind * 0.25, -1.3 - wind * 0.6];
  ctx.beginPath(); ctx.moveTo(-0.24, -1.45); ctx.lineTo(hand[0], hand[1]); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0.24, -1.45); ctx.lineTo(0.2 - wind * 0.1, -1.22 - wind * 0.3); ctx.stroke();
  ctx.fillStyle = "#6b3f1f"; ctx.beginPath(); ctx.arc(0.2 - wind * 0.1, -1.2 - wind * 0.3, 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#e0ac84"; ctx.beginPath(); ctx.arc(0, -1.7, 0.13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#1d2a5c"; ctx.beginPath(); ctx.arc(0, -1.74, 0.14, Math.PI, 0); ctx.fill(); ctx.fillRect(-0.05, -1.76, 0.24, 0.04);
  ctx.restore();
}

// ---------- 사람 그리기 도우미 (단위: 미터, 위쪽이 -y) ----------
// 두 관절 IK: 엉덩이-발목(또는 어깨-손) 사이의 무릎(팔꿈치) 위치. bend 부호로 굽는 방향
function joint(a, b, L1, L2, bend) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const d = Math.min(Math.hypot(dx, dy), L1 + L2 - 1e-4) || 1e-4;
  const x = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - x * x));
  const ux = dx / d, uy = dy / d;
  return [a[0] + ux * x - uy * h * bend, a[1] + uy * x + ux * h * bend];
}
function limb(pts, w, col) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
}
const lerp2 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
// 다리: 바지(무릎 아래까지) + 팀 색 양말 + 스파이크. toe: 발끝 방향(+1 오른쪽), heel: 뒤꿈치 들림(라디안)
function drawLeg(hip, ankle, bend, sock, toe = 1, heel = 0) {
  const knee = joint(hip, ankle, 0.47, 0.47, bend);
  const mid = lerp2(knee, ankle, 0.42);
  limb([hip, knee, mid], 0.215, "#b9bdcc");          // 바지 외곽선
  limb([hip, knee, mid], 0.185, "#f1f3f8");          // 바지
  limb([lerp2(hip, knee, 0.55), knee], 0.06, "rgba(185,189,204,.55)"); // 허벅지 주름
  limb([mid, ankle], 0.115, sock);                   // 양말
  limb([mid, lerp2(mid, ankle, 0.18)], 0.13, "#f1f3f8"); // 바짓단
  ctx.save(); ctx.translate(ankle[0], ankle[1]); ctx.scale(toe, 1); ctx.rotate(-heel);
  ctx.fillStyle = "#16171c";
  ctx.beginPath(); ctx.moveTo(-0.08, -0.05); ctx.quadraticCurveTo(0.08, -0.08, 0.19, -0.01); ctx.quadraticCurveTo(0.21, 0.04, 0.15, 0.045); ctx.lineTo(-0.09, 0.045); ctx.quadraticCurveTo(-0.11, 0, -0.08, -0.05); ctx.fill();
  ctx.fillStyle = "#e8e8ea"; ctx.fillRect(-0.02, -0.03, 0.12, 0.018);
  ctx.restore();
}

// ---------- 타자 스윙 (키프레임 + 부드러운 곡선 보간) ----------
// ang 배트 각도(도), hx/hy 손 위치, tilt 몸통 회전, shift 체중 이동, drop 무릎 낮춤,
// ff 앞발 위치, fl 앞발 들기, pivot 뒷발 뒤꿈치 들기(0~1), head 고개
const STANCE = { ang: 112, hx: -0.1, hy: -1.36, tilt: -0.1, shift: 0, drop: 0, ff: 0.3, fl: 0, pivot: 0, head: 0 };
// 배트 각도가 커지는 방향 = 화면에서 시계 반대 방향.
// 머리 뒤 → 뒤로 눕혔다가 → 홈플레이트 위 수평(임팩트) → 위로 솟구쳐 → 어깨 너머 등 뒤로 감기는 피니시
const SWING_KEYS = [
  [0, STANCE],
  [0.05, { ang: 200, hx: -0.04, hy: -1.2, tilt: -0.04, shift: 0.04, drop: 0.03, ff: 0.37, fl: 0.03, pivot: 0.3, head: 0 }],
  [0.1, { ang: 358, hx: 0.28, hy: -1.05, tilt: 0.1, shift: 0.09, drop: 0.05, ff: 0.4, fl: 0, pivot: 0.8, head: 0.04 }], // 임팩트
  [0.17, { ang: 430, hx: 0.35, hy: -1.2, tilt: 0.17, shift: 0.1, drop: 0.045, ff: 0.4, fl: 0, pivot: 1, head: 0.08 }],
  [0.27, { ang: 495, hx: 0.22, hy: -1.5, tilt: 0.21, shift: 0.09, drop: 0.03, ff: 0.4, fl: 0, pivot: 1, head: 0.1 }],
  [0.42, { ang: 548, hx: 0.04, hy: -1.62, tilt: 0.24, shift: 0.08, drop: 0.02, ff: 0.4, fl: 0, pivot: 1, head: 0.12 }], // 피니시
  [0.85, { ang: 556, hx: 0.02, hy: -1.63, tilt: 0.23, shift: 0.07, drop: 0.02, ff: 0.4, fl: 0, pivot: 1, head: 0.1 }],  // 피니시 유지
  [1.4, { ...STANCE, ang: STANCE.ang + 360 }],
];
const SWING_END = 1.4;
// 키 사이를 속도까지 이어지게(에르미트 곡선) 보간해서 끊김 없이 움직인다
function swingPose(t) {
  const K = SWING_KEYS;
  t = clamp(t, 0, SWING_END);
  let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const [t0, a] = K[i], [t1, b] = K[i + 1], h = t1 - t0, u = (t - t0) / h;
  const h00 = 2 * u ** 3 - 3 * u * u + 1, h10 = u ** 3 - 2 * u * u + u, h01 = -2 * u ** 3 + 3 * u * u, h11 = u ** 3 - u * u;
  const slope = (j, k) => (j <= 0 || j >= K.length - 1) ? 0 : (K[j + 1][1][k] - K[j - 1][1][k]) / (K[j + 1][0] - K[j - 1][0]);
  const out = {};
  for (const k in STANCE) out[k] = h00 * a[k] + h10 * h * slope(i, k) + h01 * b[k] + h11 * h * slope(i + 1, k);
  return out;
}
function batterPose(t) {
  if (t != null) return swingPose(t);
  // 준비 자세: 배트를 살짝 까딱이며 리듬을 탄다
  const w = now() / 1000;
  return { ...STANCE, ang: STANCE.ang + 7 * Math.sin(w * 2.3), hx: STANCE.hx + 0.015 * Math.sin(w * 2.3 + 0.6), hy: STANCE.hy + 0.012 * Math.sin(w * 4.6), shift: 0.015 * Math.sin(w * 1.15) };
}

function drawBat(hand, ang, alpha) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(hand[0], hand[1]); ctx.rotate(-ang * D2R);
  ctx.fillStyle = "#d9a066";
  ctx.beginPath(); ctx.moveTo(-0.03, -0.017); ctx.lineTo(0.3, -0.02); ctx.quadraticCurveTo(0.6, -0.04, 0.86, -0.036);
  ctx.arc(0.86, 0, 0.036, -Math.PI / 2, Math.PI / 2); ctx.quadraticCurveTo(0.6, 0.04, 0.3, 0.02); ctx.lineTo(-0.03, 0.017); ctx.closePath(); ctx.fill();
  if (alpha > 0.9) { ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillRect(0.35, -0.03, 0.48, 0.012); }
  ctx.fillStyle = "#3a2412"; ctx.beginPath(); ctx.ellipse(-0.04, 0, 0.018, 0.03, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// 타자 (포수 시점에서 본 오른손 타자)
function drawBatter() {
  const s = P([-0.95, 0, 0.1]); if (!s) return;
  const k = cam.f / s[2];
  const st = G.swing ? G.swing.t : null;
  const q = batterPose(st);
  const jersey = JERSEY[G.cur] || JERSEY[0];
  ctx.save(); ctx.translate(s[0], s[1]); ctx.scale(k, k);
  ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(0.02, 0, 0.62, 0.12, 0, 0, Math.PI * 2); ctx.fill();
  // 하체
  const hipY = -0.9 + q.drop, hc = [q.shift, hipY];
  const backAnkle = [-0.34 + 0.06 * q.pivot, -0.06 - 0.07 * q.pivot], frontAnkle = [q.ff, -0.06 - q.fl];
  drawLeg([hc[0] - 0.1, hipY], backAnkle, -1, jersey, 1, 0.55 * q.pivot);
  drawLeg([hc[0] + 0.1, hipY], frontAnkle, -1, jersey, 1, 0);
  // 몸통 (엉덩이 중심으로 회전)
  ctx.save(); ctx.translate(hc[0], hipY); ctx.rotate(q.tilt);
  ctx.fillStyle = "#16171c"; ctx.beginPath(); ctx.roundRect(-0.19, -0.05, 0.38, 0.07, 0.02); ctx.fill(); // 벨트
  ctx.fillStyle = jersey; ctx.beginPath();
  ctx.moveTo(-0.18, -0.02); ctx.quadraticCurveTo(-0.27, -0.35, -0.25, -0.6); ctx.quadraticCurveTo(0, -0.7, 0.25, -0.6); ctx.quadraticCurveTo(0.27, -0.35, 0.18, -0.02); ctx.closePath(); ctx.fill();
  ctx.save(); ctx.scale(0.01, 0.01); ctx.globalAlpha = clamp(1 - q.tilt * 3, 0.25, 1);
  ctx.fillStyle = "#ffd23f"; ctx.font = "bold 30px sans-serif"; ctx.textAlign = "center"; ctx.fillText("7", 0, -26); ctx.restore();
  ctx.restore();
  // 어깨 위치 (몸통 회전 반영)
  const rot = (p) => [hc[0] + p[0] * Math.cos(q.tilt) - p[1] * Math.sin(q.tilt), hipY + p[0] * Math.sin(q.tilt) + p[1] * Math.cos(q.tilt)];
  const shB = rot([-0.19, -0.58]), shF = rot([0.19, -0.58]), neck = rot([0.01, -0.66]);
  const hand = [q.hx, q.hy];
  // 스윙 잔상 (빠르게 돌 때만)
  if (st != null && st > 0.02 && st < 0.3) for (let i = 4; i >= 1; i--) { const g2 = swingPose(st - i * 0.012); drawBat([g2.hx, g2.hy], g2.ang, 0.12 * (5 - i) / 4); }
  // 팔: 위팔은 유니폼 소매, 아래팔은 피부, 손은 장갑
  const hand2 = [hand[0] - 0.05 * Math.cos(q.ang * D2R), hand[1] + 0.05 * Math.sin(q.ang * D2R)];
  for (const [sh, hd, bend] of [[shB, hand2, 1], [shF, hand, 1]]) {
    const el = joint(sh, hd, 0.3, 0.3, bend);
    limb([sh, el], 0.13, jersey);
    limb([lerp2(sh, el, 0.6), el, hd], 0.095, "#e0ac84");
  }
  drawBat(hand, q.ang, 1);
  ctx.fillStyle = "#f4f4f4"; ctx.beginPath(); ctx.arc(hand[0], hand[1], 0.055, 0, Math.PI * 2); ctx.arc(hand2[0], hand2[1], 0.052, 0, Math.PI * 2); ctx.fill();
  // 머리와 헬멧
  ctx.save(); ctx.translate(neck[0], neck[1] - 0.04); ctx.rotate(q.tilt * 0.4 + q.head);
  ctx.fillStyle = "#e0ac84"; ctx.beginPath(); ctx.arc(0.02, -0.02, 0.12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = jersey; ctx.beginPath(); ctx.arc(0, -0.05, 0.145, Math.PI * 0.85, Math.PI * 2.15); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-0.06, -0.01, 0.07, 0.085, 0, 0, Math.PI * 2); ctx.fill();   // 귀 보호대
  ctx.fillRect(0.02, -0.06, 0.2, 0.045);                                                   // 챙
  ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.beginPath(); ctx.arc(-0.03, -0.11, 0.05, Math.PI, Math.PI * 1.6); ctx.fill();
  ctx.restore();
  ctx.restore();
}

// ---------- HUD, 배너 ----------
function updHud() {
  $("hrN").textContent = G.hr;
  $("longN").textContent = G.total + "m";
  $("ballsN").textContent = `남은 공 ${BALLS - G.balls}`;
  $("outs").innerHTML = Array.from({ length: BALLS }, (_, i) => `<i class="${i < G.balls ? "x" : ""}"></i>`).join("");
  $("whoBox").hidden = G.n < 2;
  if (G.n > 1) {
    $("who").textContent = `${G.cur + 1}P`;
    $("who").style.color = PCOL[G.cur];
    const { L } = leader(G.cur);
    $("goal").textContent = L ? `1위 ${L.hr}개` : "선공";
  }
}
function banner(title, sub, cls, color) {
  const b = $("banner");
  b.className = ""; void b.offsetWidth;
  b.className = "show " + (cls || "");
  $("bTitle").textContent = title; $("bSub").textContent = sub || "";
  $("bTitle").style.color = color || "";
}
function finish() {
  toState("over");
  if (G.n > 1) {
    if (!G.players[G.cur]) G.players[G.cur] = rec();
    const rows = ranking(G.n), stopped = G.players.filter(Boolean).length < G.n;
    const top = rows.filter((r) => r.rank === 1), second = rows[top.length];
    $("endHead").textContent = `${G.n}명 대전 결과`;
    $("endScore").textContent = top.length > 1 ? "무승부!" : `${top[0].i + 1}P 승리!`;
    $("endScore").style.color = top.length > 1 ? "" : PCOL[top[0].i];
    $("endMsg").textContent = stopped ? "중간에 끝냈어요"
      : G.walkoff ? `${G.cur + 1}P 끝내기 홈런으로 역전승!`
      : top.length > 1 ? "홈런 수도 비거리 합도 똑같아요. 한 판 더?"
      : second && second.hr === top[0].hr ? `홈런 ${top[0].hr}개 동점, 비거리 합 ${top[0].total - second.total}m 차이로 승리!`
      : `홈런 ${top[0].hr}개로 승리!`;
    $("endRank").innerHTML = rows.map(rowHtml).join("");
    $("endRank").hidden = false; $("endStats").hidden = true;
  } else {
    const nb = G.hr > best;
    if (nb) { best = G.hr; try { localStorage.setItem("hr-best", best); } catch {} }
    $("endHead").textContent = "홈런 더비 결과";
    $("endScore").textContent = `홈런 ${G.hr}개`; $("endScore").style.color = "";
    $("endMsg").textContent = nb && G.hr > 0 ? "새 기록이에요!" : G.hr >= 5 ? "홈런 타자 등극!" : G.hr ? "좋은 스윙이었어요" : "다음엔 담장을 넘겨봐요";
    $("endL1").textContent = "비거리 합"; $("endLong").textContent = G.total + "m";
    $("endL2").textContent = "최장 비거리"; $("endPerf").textContent = G.longest ? G.longest + "m" : "-";
    $("endL3").textContent = "최고 기록"; $("endBest").textContent = best + "개";
    $("endRank").hidden = true; $("endStats").hidden = false;
  }
  show("end");
}
function show(id) {
  for (const o of ["title", "settings", "calib", "end", "turn", "players"]) $(o).classList.toggle("on", o === id);
  $("hud").classList.toggle("on", !id);
  if (id === "title") refreshChips();
}
function refreshChips() {
  $("delayChip").textContent = `TV 지연 ${S.delay}ms`;
  $("bestChip").textContent = `최고 기록 홈런 ${best}개`;
  $("sensChip").textContent = sensorOK ? "센서 연결됨" : sensorAsked ? "센서 없음 · 탭으로 스윙" : "센서: 시작하면 연결돼요";
  $("sensChip").classList.toggle("ok", sensorOK);
}

// ---------- 센서 ----------
let sensorOK = false, sensorAsked = false, meter = 0;
const det = { armed: false, peak: 0, peakT: 0, startT: 0, cool: 0 };
function onMotion(e) {
  const r = e.rotationRate, a = e.acceleration;
  let m;
  if (r && (r.alpha != null || r.beta != null)) m = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0);
  else if (a && a.x != null) m = Math.hypot(a.x, a.y, a.z) * 60;
  else return;
  if (!sensorOK) { sensorOK = true; refreshChips(); }
  const t = now(), s = SENS[S.sens];
  meter = Math.max(meter, m);
  if (t < det.cool) return;
  if (!det.armed) { if (m > s.thr) Object.assign(det, { armed: true, peak: m, peakT: t, startT: t }); return; }
  if (m > det.peak) { det.peak = m; det.peakT = t; }
  if (t - det.startT > 110 || m < det.peak * 0.45) {
    det.armed = false; det.cool = t + 600;
    swing(det.peakT, clamp((det.peak - s.thr) / (s.full - s.thr), 0.05, 1), "motion");
  }
}
async function askSensor() {
  if (sensorAsked) return;
  sensorAsked = true;
  try { if (typeof DeviceMotionEvent?.requestPermission === "function") await DeviceMotionEvent.requestPermission(); } catch {}
  addEventListener("devicemotion", onMotion);
  setTimeout(refreshChips, 800);
}
let wake = null;
async function goBig() {
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: "hide" }); } catch {}
  try { await screen.orientation?.lock?.("landscape"); } catch {}
  try { wake = await navigator.wakeLock?.request("screen"); } catch {}
}
// 앱이 내려가거나 화면이 꺼지면 모든 소리를 멈추고, 돌아오면 다시 켠다
function appPause() { BGM.el?.pause(); A.ctx?.suspend?.().catch(() => {}); }
function appResume() { A.ctx?.resume?.().catch(() => {}); if (BGM.on) BGM.el?.play().catch(() => {}); }
window.__appPause = appPause; window.__appResume = appResume;   // 안드로이드 앱이 직접 부름
addEventListener("pagehide", appPause);
addEventListener("blur", () => { if (document.visibilityState === "hidden") appPause(); });
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "hidden") appPause(); else appResume();
  if (document.visibilityState === "visible" && wake?.released !== false) { try { wake = await navigator.wakeLock?.request("screen"); } catch {} }
});

// 탭 / 키보드 스윙 (세기 고정)
cv.addEventListener("pointerdown", () => swing(now(), 0.8, "tap"));
addEventListener("keydown", (e) => {
  if ((e.code === "Space" || e.code === "Enter") && (G.state !== "title" && G.state !== "over")) { e.preventDefault(); swing(now(), 0.8, "key"); }
});

// ---------- TV 지연 보정 ----------
const MAX_DELAY = 1500;
const CAL = { n: 8, period: 2000, start: 0, hits: [], timer: 0 };
function calibStart() {
  audioInit(); askSensor(); bgmStop();   // 박자 맞추기에 방해되지 않게
  show("calib"); G.state = "calib";
  CAL.hits = []; CAL.start = now() + 1200;
  $("calibMsg").textContent = `0 / ${CAL.n}`;
  cancelAnimationFrame(CAL.timer);
  const loop = () => {
    if (G.state !== "calib") return;
    const ph = (now() - CAL.start) % CAL.period;
    $("lamp").classList.toggle("on", now() > CAL.start && ph < 130);
    CAL.timer = requestAnimationFrame(loop);
  };
  loop();
}
function calibHit(t) {
  if (t < CAL.start || CAL.hits.length >= CAL.n) return;
  let off = (t - CAL.start) % CAL.period;   // 마지막 번쩍임 이후 경과
  if (off > CAL.period * 0.85) off -= CAL.period; // 살짝 일찍 친 경우
  CAL.hits.push(off);
  const done = CAL.hits.length >= CAL.n;
  if (done) {
    const sorted = CAL.hits.slice(2).sort((a, b) => a - b); // 처음 2번은 연습
    const med = sorted[sorted.length >> 1];
    S.delay = clamp(Math.round(med / 5) * 5, 0, MAX_DELAY); save();
    $("calibMsg").textContent = `측정 끝! TV 지연 약 ${S.delay}ms 로 맞췄어요`;
  } else $("calibMsg").textContent = `${CAL.hits.length} / ${CAL.n}`;
}
$("lamp").addEventListener("pointerdown", () => calibHit(now()));
$("calib").addEventListener("pointerdown", (e) => { if (e.target.id === "calib") calibHit(now()); });
$("calibAgain").onclick = calibStart;
$("calibDone").onclick = () => { G.state = "title"; show("title"); };

// ---------- 설정 화면 ----------
function syncSettings() {
  for (const el of document.querySelectorAll(".seg")) {
    const k = el.dataset.k;
    [...el.children].forEach((b, i) => b.setAttribute("aria-pressed", String(S[k] === i)));
  }
  $("delay").value = S.delay;
  $("delayVal").textContent = `${S.delay}ms · 헛스윙 때 "늦었어요"가 자주 뜨면 올리고, "빨랐어요"가 뜨면 내리세요`;
  const s = SENS[S.sens];
  $("meterThr").style.left = (s.thr / 2000) * 100 + "%";
}
for (const el of document.querySelectorAll(".seg")) {
  [...el.children].forEach((b, i) => (b.onclick = () => {
    S[el.dataset.k] = i; save(); syncSettings();
    if (A.master) A.master.gain.value = S.sound ? 0.9 : 0;
  }));
}
$("delay").oninput = (e) => { S.delay = +e.target.value; save(); syncSettings(); };
for (const [id, d] of [["dMinus", -20], ["dPlus", 20]]) $(id).onclick = () => { S.delay = clamp(S.delay + d, 0, MAX_DELAY); save(); syncSettings(); };
$("toSet").onclick = () => { askSensor(); syncSettings(); show("settings"); G.state = "settings"; meterLoop(); };
$("setDone").onclick = () => { G.state = "title"; show("title"); };
function meterLoop() {
  if (G.state !== "settings") return;
  $("meterBar").style.width = clamp((meter / 2000) * 100, 0, 100) + "%";
  meter *= 0.9;
  requestAnimationFrame(meterLoop);
}

// ---------- 시작 ----------
$("play").onclick = async () => { audioInit(); askSensor(); goBig(); bgmPlay(); newGame(1); };
$("play2").onclick = () => { show("players"); };
$("pBack").onclick = () => show("title");
for (const b of document.querySelectorAll("[data-n]")) b.onclick = () => { audioInit(); askSensor(); goBig(); bgmPlay(); newGame(+b.dataset.n); };
$("turnGo").onclick = () => startTurn();
$("toCalib").onclick = calibStart;
$("again").onclick = () => newGame();
$("home").onclick = () => { G.state = "title"; show("title"); };
$("quit").onclick = (e) => { e.stopPropagation(); finish(); };
$("quit").addEventListener("pointerdown", (e) => e.stopPropagation());

setCam(); updHud(); refreshChips();
let last = now();
function frame(t) {
  const dtR = Math.min(0.05, (t - last) / 1000); last = t;
  update(t, dtR); render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 테스트용 핸들
window.__hr = { G, S, BGM, swing, hit, contact, simulate };
