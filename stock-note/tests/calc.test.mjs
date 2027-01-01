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
const u = (type, date, qty, price, fx, o = {}) => t(type, date, qty, price, { stock: '애플', cur: 'USD', fx, ...o });
test('달러 거래: 달러 손익과 환율 차이를 넣은 원화 손익', () => {
  const rs = [u('buy', '2026-01-02', 10, 200, 1300), u('sell', '2026-02-02', 4, 210.5, 1400), u('div', '2026-03-02', undefined, undefined, 1400, { amount: 2.5 })];
  const r = c.compute(rs), s = r.stocks.get('애플|usd');
  assert.equal(s.avg, 200); assert.equal(s.realized, 42); assert.equal(s.realizedK, 4 * 210.5 * 1400 - 4 * 200 * 1300);
  assert.equal(s.divK, 3500); assert.equal(r.total.cost, 6 * 200 * 1300); assert.equal(r.total.usdCost, 1200);
  assert.equal(c.periodStats(rs, r, 'month', 2026, '2026-04-15').realized[1], s.realizedK);
  const p = c.compute(rs, S, { '애플|usd': { price: 250 } }, 1450);
  assert.equal(p.total.value, 6 * 250 * 1450);
});
test('달러로 손해여도 환율로 원화 이익이 될 수 있음', () => {
  const s = c.compute([u('buy', '2026-01-02', 1, 100, 1200), u('sell', '2026-02-02', 1, 99, 1400)]).sells[0];
  assert.equal(s.profit, -1); assert.equal(s.profitK, 18600);
});
test('같은 이름이라도 원화·달러 종목은 섞지 않음', () => {
  assert.equal(c.compute([t('buy', '2026-01-02', 1, 100, { stock: 'X' }), u('buy', '2026-01-02', 1, 100, 1300, { stock: 'X' })]).stocks.size, 2);
});
test('미국 수수료와 CSV 왕복, 환율 없는 달러 거래는 거절', () => {
  const rs = [u('buy', '2026-01-02', 10, 200, 1300), u('sell', '2026-02-02', 10, 210, 1300)];
  assert.equal(c.compute(rs, { ...S, feeOn: true }).sells[0].profit, 100 - 5 - 5.25);
  const { records } = c.fromCSV(c.toCSV(rs), () => 'x');
  assert.equal(records[1].cur, 'USD'); assert.equal(records[1].fx, 1300);
  assert.match(c.fromCSV('날짜,구분,종목,수량,단가,통화\n2026-01-05,매수,AAPL,1,1,USD', () => 'x').errors[0].why, /환율/);
  assert.equal(c.resolveStock('aapl'), '애플'); assert.equal(c.isKnownUs('schd'), true); assert.equal(c.signedUsd(-1.5), '−$1.50');
});
test('금액 표기', () => {
  assert.equal(c.hangulWon(123456000), '1억 2,345만 6,000원'); assert.equal(c.shortWon(36100), '3.6만');
  assert.equal(c.signedWon(-500), '−500원'); assert.equal(c.signedWon(-0.2), '0원'); assert.equal(c.parseNum('abc'), null); assert.equal(c.parseNum(''), null);
});

test('CSV: 미래 날짜는 거절하고, 기록번호 없는 같은 거래는 두 번 넣지 않음', () => {
  const csv = '날짜,구분,종목명,수량,단가\n2026-05-01,매수,카카오,10,50000\n2026-05-01,매수,카카오,10,50000\n2090-05-01,매수,카카오,1,100\n';
  const load = (cur) => {
    const made = new Set(), { records, errors } = c.fromCSV(csv, () => { const id = 'm' + ++n; made.add(id); return id; });
    return { ...c.mergeCSV(cur, records, made), errors };
  };
  const first = load([]);
  assert.deepEqual([first.added, first.skipped, first.errors.length], [2, 0, 1]);
  const again = load(first.records);
  assert.deepEqual([again.added, again.skipped, again.records.length], [0, 2, 2]);
  assert.equal(load(first.records.slice(1)).added, 1);
});

test('CSV: 기록번호가 같으면 내용을 바꾸고 사진은 지킴', () => {
  const old = t('buy', '2026-01-02', 1, 100, { photos: ['p'] });
  const r = c.mergeCSV([old], [{ ...old, price: 200, photos: [], createdAt: 999 }], new Set());
  assert.equal(r.changed, 1);
  assert.deepEqual([r.records[0].price, r.records[0].photos, r.records[0].createdAt], [200, ['p'], old.createdAt]);
});

test('배당만 적은 종목은 판 종목과 구분', () => {
  assert.ok(!one(c.compute([d('2026-01-02', 100)])).traded);
  assert.ok(one(c.compute([t('buy', '2026-01-02', 1, 100)])).traded);
});

test('달력 칸 금액', () => {
  assert.deepEqual([50000, 9990000, 9999000, 12345678, 99900000, 123456789].map(c.dayWon), ['5만', '999만', '1천만', '1.2천만', '1억', '1.2억']);
});

test('계좌 찾기: 치는 중이거나 첫소리만 쳐도 나옴', () => {
  const all = ['박채원 키움', '박채원 한투 연금', '박지훈 키움', '김민지 토스'], f = (q) => all.filter((a) => c.finds(a, q)).length;
  assert.deepEqual(['박', '박ㅊ', '박채', '박챙', '박채우', '박채원', 'ㅂㅊㅇ', '키움', '박채 키움', '박채원키움', '이', ''].map(f), [3, 2, 2, 2, 2, 2, 2, 2, 1, 1, 0, 4]);
});

test('계좌 이름', () => {
  const all = ['박채원 키움', '박채원 한투', '김민지 토스'];
  assert.equal(c.sameAccount(' 박채원키움 ', all), '박채원 키움');
  assert.equal(c.sameAccount('', all), '기본 계좌');
  assert.equal(c.sameAccount('새 계좌', all), '새 계좌');
  assert.deepEqual([[], [all[0]], all.slice(0, 2), all.slice(1)].map((p) => c.accountsText(p, all)), ['전체 계좌 3개', '박채원 키움', '박채원 계좌 2개', '박채원·김민지 계좌 2개']);
});

test('CSV: 줄을 복사해 기록번호가 겹치면 원래 기록은 두고 새 거래로 더함', () => {
  const old = { id: 'a', type: 'buy', date: '2026-12-01', account: 'K', stock: '삼성전자', qty: 10, price: 70000, memo: '', photos: ['p'], createdAt: 1, updatedAt: 1 };
  const [head, line] = c.toCSV([old]).trim().split('\r\n'), copy = line.replace('12-01', '12-20').replace(',10,70000', ',3,80000');
  let n = 0; const id = () => 'new' + ++n;
  for (const rows of [[line, copy], [copy, line]]) {
    const m = c.mergeCSV([old], c.fromCSV([head, ...rows].join('\r\n'), id).records, new Set(), id);
    assert.deepEqual([m.added, m.changed, m.records.length], [1, 0, 2]);
    assert.deepEqual(m.records[0], old);
    assert.equal(m.records[1].qty, 3);
    // 같은 파일을 다시 불러와도 또 늘지 않는다
    const again = c.mergeCSV(m.records, c.fromCSV([head, ...rows].join('\r\n'), id).records, new Set(), id);
    assert.deepEqual([again.added, again.changed, again.skipped], [0, 0, 1]);
  }
});
