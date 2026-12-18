import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeTiming, contact, simulate, wallDist, describe } from "../homerun/physics.js";

test("타이밍 판정", () => {
  assert.equal(judgeTiming(0), "perfect");
  assert.equal(judgeTiming(-35), "perfect");
  assert.equal(judgeTiming(60), "good");
  assert.equal(judgeTiming(-120), "weak");
  assert.equal(judgeTiming(200), "miss");
});

test("펜스 거리: 가운데 122m, 파울라인 99m", () => {
  assert.equal(Math.round(wallDist(0)), 122);
  assert.equal(Math.round(wallDist(45)), 99);
  assert.equal(Math.round(wallDist(-45)), 99);
});

test("강하게 정타면 홈런, 약하면 아님", () => {
  assert.equal(simulate(48, 28, 0).homer, true);
  assert.equal(simulate(30, 28, 0).homer, false);
  assert.equal(simulate(48, 28, 60).homer, false); // 파울
  assert.equal(simulate(48, 28, 60).foul, true);
});

test("빨리 치면 당겨치기(좌측), 늦으면 밀어치기(우측)", () => {
  const mid = () => 0.5;
  assert.ok(contact(-70, 1, mid).spray < 0);
  assert.ok(contact(70, 1, mid).spray > 0);
  assert.equal(contact(300, 1, mid).quality, "miss");
});

test("퍼펙트 + 센 스윙은 거의 항상 홈런", () => {
  let n = 0;
  for (let i = 0; i < 300; i++) {
    const c = contact((i % 41) - 20, 0.85);
    if (simulate(c.ev, c.launch, c.spray).homer) n++;
  }
  assert.ok(n > 270, `홈런 ${n}/300`);
});

test("결과 문구", () => {
  const c = contact(0, 1, () => 0.5);
  assert.equal(describe(c, simulate(c.ev, c.launch, c.spray)), "홈런");
  assert.equal(describe({ quality: "miss" }), "헛스윙");
});
