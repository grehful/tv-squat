// 메모리 시세 앱(memprice-android/www) 계산 로직 테스트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
for (const f of ['data.js', 'logic.js']) {
  vm.runInContext(readFileSync(new URL('../memprice-android/www/' + f, import.meta.url), 'utf8'), ctx);
}
const { mergeSeries, latestBy, isValidEntry, parseMonth } = ctx.MemLogic;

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
