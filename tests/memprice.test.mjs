// 메모리 시세 앱(memprice-android/www) 계산 로직 테스트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
for (const f of ['data.js', 'logic.js']) {
  vm.runInContext(readFileSync(new URL('../memprice-android/www/' + f, import.meta.url), 'utf8'), ctx);
}
const { mergeSeries, latestBy, isValidEntry, parseMonth, sliceDays } = ctx.MemLogic;

test('기본 데이터는 모두 올바른 행이다', () => {
  assert.ok(ctx.MEM_PRICES.length > 10);
  for (const r of ctx.MEM_PRICES) assert.ok(isValidEntry(r), JSON.stringify(r));
});

test('직접 입력값이 같은 월·품목·종류의 기본값을 덮어쓴다', () => {
  const base = [{ month: '2026-10', product: 'A', kind: '고정거래가', price: 10 }];
  const mine = [{ month: '2026-10', product: 'A', kind: '고정거래가', price: 12, id: 'x' }];
  const s = mergeSeries(base, mine);
  assert.equal(s.length, 1);
  assert.equal(s[0].price, 12);
  assert.equal(s[0].origin, '직접 입력');
});

test('월 순으로 정렬하고 잘못된 행은 버린다', () => {
  const s = mergeSeries([
    { month: '2026-11', product: 'A', kind: 'k', price: 3 },
    { month: '2026-01', product: 'A', kind: 'k', price: 1 },
    { month: '2026/02', product: 'A', kind: 'k', price: 2 },
    { month: '2026-03', product: 'A', kind: 'k', price: -1 },
  ], []);
  assert.equal(s.map((r) => r.month).join(','), '2026-01,2026-11');
});

test('최신값과 직전 집계 대비 변화율', () => {
  const s = mergeSeries(ctx.MEM_PRICES, []);
  const nand = latestBy(s).find((r) => r.product === 'NAND 128Gb MLC' && r.kind === '고정거래가');
  assert.equal(nand.month, '2026-11');
  assert.equal(nand.price, 28.2);
  assert.equal(nand.changePct, -7.8);
  const one = latestBy(mergeSeries([{ month: '2026-01', product: 'B', kind: 'k', price: 5 }], []));
  assert.equal(one[0].changePct, null);
});

test('월과 날짜를 UTC로 해석한다', () => {
  assert.equal(parseMonth('2026-11'), Date.UTC(2026, 10, 1));
  assert.equal(parseMonth('2026-12-07'), Date.UTC(2026, 11, 7));
});

test('우선순위: 직접 입력 > 자동 수집 > 조사값', () => {
  const k = { month: '2026-12-10', product: 'A', kind: '현물가' };
  const s1 = mergeSeries([{ ...k, price: 1 }], [], [{ ...k, price: 2, high: 3, low: 1.5 }]);
  assert.equal(s1[0].price, 2);
  assert.equal(s1[0].origin, '자동');
  assert.equal(s1[0].high, 3);
  const s2 = mergeSeries([{ ...k, price: 1 }], [{ ...k, price: 9 }], [{ ...k, price: 2 }]);
  assert.equal(s2[0].price, 9);
});

test('첫 기록은 페이지가 준 등락률을 쓴다', () => {
  const l = latestBy(mergeSeries([], [], [{ month: '2026-12-10', product: 'A', kind: 'k', price: 5, changePct: -0.68 }]));
  assert.equal(l[0].changePct, -0.7);
});

test('기간 자르기와 시작 전 기준값', () => {
  const rows = mergeSeries([], [], [
    { month: '2026-11-01', product: 'A', kind: 'k', price: 1 },
    { month: '2026-12-01', product: 'A', kind: 'k', price: 2 },
    { month: '2026-12-08', product: 'A', kind: 'k', price: 3 },
  ]);
  const w = sliceDays(rows, 7);
  assert.equal(w.rows.map((r) => r.price).join(','), '2,3');
  assert.equal(w.base.price, 1);
  const all = sliceDays(rows, 0);
  assert.equal(all.rows.length, 3);
  assert.equal(all.base, null);
});
