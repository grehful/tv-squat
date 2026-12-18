// 홈런 더비: 타이밍 판정, 타구 계산, 비행 시뮬레이션 (화면과 무관한 순수 계산)
// 좌표계(미터): 홈플레이트 = 원점, z = 중견수 방향, x = 1루(우익) 방향, y = 위

export const WALL_H = 3.2;          // 외야 펜스 높이
export const FOUL_DEG = 45;         // 파울 라인 각도
export const DRAG = 0.0024;         // 공기 저항 계수
const G = 9.8;
const D2R = Math.PI / 180;

// 펜스까지 거리: 좌우 파울 라인 99m, 가운데 122m
export function wallDist(sprayDeg) {
  return 99 + 23 * Math.cos(2 * Math.max(-FOUL_DEG, Math.min(FOUL_DEG, sprayDeg)) * D2R);
}

// 모든 방향의 담장 거리 (파울 지역은 점점 가까워짐)
export function wallR(angDeg) {
  const a = Math.abs(angDeg);
  return a <= FOUL_DEG ? wallDist(angDeg) : 99 - (a - FOUL_DEG) * 1.1;
}

// 타이밍 오차(ms, 음수 = 빠름) → 판정
export function judgeTiming(errMs) {
  const a = Math.abs(errMs);
  if (a <= 35) return "perfect";
  if (a <= 80) return "good";
  if (a <= 140) return "weak";
  return "miss";
}

// 타이밍 오차와 스윙 세기(0~1)로 타구 초기값을 정한다.
// 반환: { quality, ev(m/s), launch(도), spray(도) } — 헛스윙이면 quality "miss"
export function contact(errMs, power, rnd = Math.random) {
  const quality = judgeTiming(errMs);
  if (quality === "miss") return { quality };
  const p = Math.max(0, Math.min(1, power));
  const r = (a, b) => a + (b - a) * rnd();
  let ev, launch;
  if (quality === "perfect") {
    ev = 37 + 13 * p + r(-1, 1);
    launch = r(24, 33);
  } else if (quality === "good") {
    ev = 31 + 11 * p + r(-2, 2);
    launch = r(8, 42);
  } else {
    ev = 21 + 8 * p + r(-2, 2);
    launch = rnd() < 0.5 ? r(-12, 4) : r(52, 72);   // 땅볼 아니면 뜬공
  }
  // 우타자 기준: 빨리 치면 당겨서 좌측(-), 늦으면 밀어서 우측(+)
  const spray = Math.max(-70, Math.min(70, errMs * 0.42 + r(-5, 5)));
  return { quality, ev, launch, spray };
}

// 타구 비행 시뮬레이션. 펜스를 넘으면 관중석 경사면에 떨어질 때까지 계산한다.
export function simulate(ev, launchDeg, sprayDeg, dt = 1 / 120) {
  const L = launchDeg * D2R, S = sprayDeg * D2R;
  let x = 0, y = 0.9, z = 0.3;
  let vx = ev * Math.cos(L) * Math.sin(S);
  let vy = ev * Math.sin(L);
  let vz = ev * Math.cos(L) * Math.cos(S);
  const pts = [{ t: 0, x, y, z }];
  let t = 0, apex = y, crossed = false, homer = false, wallHit = false;
  const foul = Math.abs(sprayDeg) > FOUL_DEG;
  for (let i = 0; i < 4000; i++) {
    const v = Math.hypot(vx, vy, vz);
    vx -= DRAG * v * vx * dt;
    vy -= (G + DRAG * v * vy) * dt;
    vz -= DRAG * v * vz * dt;
    x += vx * dt; y += vy * dt; z += vz * dt; t += dt;
    apex = Math.max(apex, y);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(x, z) / D2R;
    const wd = wallR(ang);
    if (!crossed && r >= wd) {
      crossed = true;
      if (y > WALL_H) homer = !foul;
      else { wallHit = true; pts.push({ t, x, y, z }); break; }
    }
    // 펜스 너머 관중석은 경사면: 펜스에서 멀어질수록 높아짐
    const floor = crossed ? WALL_H + (r - wd) * 0.55 : 0;
    if (y <= floor) { y = floor; pts.push({ t, x, y, z }); break; }
    if (i % 2 === 0) pts.push({ t, x, y, z });
  }
  const last = pts[pts.length - 1];
  return {
    pts, homer, wallHit, foul,
    dist: Math.hypot(last.x, last.z),
    apex, hang: last.t,
  };
}

// 결과 문구
export function describe(c, sim) {
  if (c.quality === "miss") return "헛스윙";
  if (sim.foul) return "파울";
  if (sim.homer) return "홈런";
  if (sim.wallHit) return "펜스 직격";
  if (c.launch < 8) return "땅볼";
  if (c.launch > 50) return "내야 뜬공";
  if (sim.dist > 60) return "외야 플라이";
  return "라인드라이브";
}
