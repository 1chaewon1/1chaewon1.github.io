// 실행: node --test stock-note/tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calc.js';

let n = 0;
const t = (type, date, qty, price, o = {}) => ({ id: 'r' + ++n, type, date, qty, price, stock: '삼성전자', account: 'A', memo: '', photos: [], createdAt: n, ...o });
const d = (date, amount, o = {}) => t('div', date, undefined, undefined, { amount, ...o });
const S = c.DEFAULT_SETTINGS;
const one = (r) => r.stocks.get('삼성전자');

test('이동평균 단가와 실현손익', () => {
  const r = c.compute([t('buy', '2026-01-02', 10, 70000), t('buy', '2026-02-02', 10, 80000), t('sell', '2026-03-02', 5, 90000), d('2026-04-02', 3610)]);
  const s = one(r);
  assert.equal(s.qty, 15); assert.equal(s.avg, 75000); assert.equal(s.realized, 75000);
  assert.equal(s.bought, 1500000); assert.equal(s.div, 3610); assert.equal(r.total.cost, 1125000);
  assert.ok(Math.abs(s.rate - 78610 / 1500000) < 1e-12);
});
test('입력 순서가 아니라 날짜순으로 계산', () => {
  const sell = t('sell', '2026-03-02', 10, 90000), buy = t('buy', '2026-01-02', 10, 70000);
  assert.equal(one(c.compute([sell, buy])).realized, 200000);
});
test('같은 날 매도를 먼저 적어도 그날 매수를 먼저 반영', () => {
  const r = c.compute([t('sell', '2026-03-02', 10, 90000), t('buy', '2026-03-02', 10, 70000)]);
  assert.equal(one(r).realized, 200000); assert.equal(r.sells[0].excess, 0);
});
test('같은 날 팔고 다시 사면 적은 순서대로', () => {
  const r = c.compute([t('buy', '2026-01-02', 10, 100), t('sell', '2026-03-02', 10, 200), t('buy', '2026-03-02', 10, 300)]);
  assert.equal(one(r).realized, 1000); assert.equal(one(r).avg, 300);
});
test('계좌별 평균단가를 섞지 않음', () => {
  const r = c.compute([t('buy', '2026-01-02', 10, 100), t('buy', '2026-01-02', 10, 200, { account: 'B' }), t('sell', '2026-02-02', 10, 200, { account: 'B' })]);
  assert.equal(one(r).realized, 0); assert.equal(one(r).avg, 100);
});
test('매수 기록보다 많이 판 수량은 손익에서 제외하고 표시', () => {
  const r = c.compute([t('buy', '2026-01-02', 5, 100), t('sell', '2026-02-02', 8, 200)]);
  assert.equal(r.sells[0].excess, 3); assert.equal(one(r).realized, 500); assert.equal(one(r).qty, 0);
  assert.equal(c.compute([t('sell', '2026-02-02', 8, 200)]).sells[0].profit, null);
});
test('소수점 수량이 정확히 0이 됨', () => {
  const s = one(c.compute([t('buy', '2026-01-02', 0.1, 100), t('buy', '2026-01-03', 0.2, 100), t('sell', '2026-02-02', 0.3, 100)]));
  assert.equal(s.qty, 0); assert.equal(s.cost, 0);
});
test('수수료·세금은 켰을 때만, 직접 적은 값 우선', () => {
  const rs = [t('buy', '2026-01-02', 10, 100000), t('sell', '2026-02-02', 10, 110000)];
  assert.equal(one(c.compute(rs)).realized, 100000);
  assert.equal(one(c.compute(rs, { ...S, feeOn: true })).realized, 100000 - 150 - 165 - 2200);
  rs[1].tax = 0;
  assert.equal(one(c.compute(rs, { ...S, feeOn: true })).realized, 100000 - 150 - 165);
});
test('현재가를 적으면 평가금과 수익률에 반영', () => {
  const r = c.compute([t('buy', '2026-01-02', 10, 100)], S, { 삼성전자: { price: 120, date: '2026-02-01' } });
  assert.equal(r.total.value, 1200); assert.equal(one(r).rate, 0.2);
});
test('월별·연별 통계', () => {
  const rs = [t('buy', '2025-01-02', 100, 100), t('sell', '2025-05-02', 10, 200), t('sell', '2026-02-02', 10, 50), t('sell', '2026-03-02', 10, 130), d('2026-03-10', 777)];
  const r = c.compute(rs), m = c.periodStats(rs, r, 'month', 2026, '2026-04-15');
  assert.equal(m.realized[1], -500); assert.equal(m.realized[2], 300); assert.equal(m.dividend[2], 777);
  assert.equal(m.cumulative[3], -200); assert.equal(m.cumulative[4], null);
  assert.equal(m.winRate, 0.5); assert.equal(m.best.profit, 300); assert.equal(m.worst.profit, -500);
  const y = c.periodStats(rs, r, 'year', null, '2026-04-15');
  assert.deepEqual(y.keys, ['2025', '2026']); assert.deepEqual(y.cumulative, [1000, 800]);
});
test('CSV 내보내기 → 불러오기', () => {
  const rs = [t('buy', '2026-01-02', 1.5, 100, { memo: '쉼표, "따옴표"\n줄바꿈', fee: 3 }), d('2026-02-02', 500)];
  const { records, errors } = c.fromCSV(c.toCSV(rs), () => 'x');
  assert.equal(errors.length, 0); assert.equal(records[0].memo, rs[0].memo); assert.equal(records[0].fee, 3);
  assert.equal(records[0].id, rs[0].id); assert.equal(records[1].amount, 500);
});
test('엑셀에서 고친 CSV와 잘못된 줄', () => {
  const { records, errors } = c.fromCSV('날짜,구분,종목명,수량,단가\n2026.1.5,매수,005930,"1,000","70,000"\n2026-02-30,매수,기아,1,1\n', () => 'x');
  assert.equal(records[0].date, '2026-01-05'); assert.equal(records[0].stock, '삼성전자'); assert.equal(records[0].qty, 1000);
  assert.deepEqual(errors.map((e) => e.line), [3]);
});
test('금액 표기', () => {
  assert.equal(c.hangulWon(123456000), '1억 2,345만 6,000원'); assert.equal(c.shortWon(36100), '3.6만');
  assert.equal(c.signedWon(-500), '−500원'); assert.equal(c.signedWon(-0.2), '0원'); assert.equal(c.parseNum('abc'), null); assert.equal(c.parseNum(''), null);
});
