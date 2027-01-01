// 실행: node --test stock-note/tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTrades, findDate, readings, matchName } from '../scan-parse.js';
import { knownNames } from '../calc.js';

// 글로 그린 화면을 엔진이 돌려주는 모양으로 바꾼다. 한글은 두 칸을 차지한다.
const screen = (txt) => txt.replace(/^\n|\n\s*$/g, '').split('\n').map((line, n) => {
  const words = []; let x = 0;
  for (const part of line.split(/(\s+)/)) {
    const w = [...part].reduce((s, c) => s + (/[가-힣]/.test(c) ? 2 : 1), 0) * 15;
    if (part.trim()) words.push({ t: part, x0: x, x1: x + w, y0: n * 50, y1: n * 50 + 30 });
    x += w;
  }
  return { words };
});
const read = (txt, extra = []) => parseTrades(screen(txt), { names: [...extra, ...knownNames()], today: '2027-01-01' });
const brief = (ts) => ts.map((t) => [t.type, t.date, t.stock, t.qty, t.price ?? t.amount, t.sure].join(' '));

test('카드형: 이름 → 날짜 → 이름표 있는 숫자', () => {
  assert.deepEqual(brief(read(`
2:35                         LTE 87%
거래내역
전체    매수    매도
2026.10.01 ~ 2026.12.31
삼성전자                          매수
2026.12.03 키움증권
수량                            10주
단가                         71,5008
거래금액                    715,000원
하이닉스                          매도
20261204 키움증권
수량                             3주
단가                         182300원
거래금액                     546,900원
홈     주식     자산     전체`)), ['buy 2026-12-03 삼성전자 10 71500 true', 'sell 2026-12-04 SK하이닉스 3 182300 true']);
});

test('날짜 머리글 아래 여러 거래', () => {
  assert.deepEqual(brief(read(`
주문내역
12월 3일
삼성전자                     715,000원
10주 구매                주당 71500원
카카오                       90,000원
2주 판매                 주당 45,000원
1월 5일
KODEX 200                   920,375원
25주 구매                주당 36,815원`)), ['buy 2026-12-03 삼성전자 10 71500 true', 'sell 2026-12-03 카카오 2 45000 true', 'buy 2026-01-05 KODEX 200 25 36815 true']);
});

test('두 줄 표: 수량과 단가가 뒤바뀌지 않음', () => {
  const ts = read(`
거래일자         종목명          거래단가
거래구분         거래수량        거래금액
2026/12/03       삼성전자          71,500
현금매수               10         715,000
2026/12/04       카카오뱅크        21.450
현금매도              120       2,574,000`);
  assert.deepEqual(brief(ts), ['buy 2026-12-03 삼성전자 10 71500 true', 'sell 2026-12-04 카카오뱅크 120 21450 true']);
});

test('머리글 없이 수량과 단가가 비슷하면 맞다고 하지 않음', () => {
  const [t] = read(`
2026.12.03
어떤종목    매수
3,000    1,200    3,600,000`);
  assert.equal(t.sure, false);
  assert.match(t.notes.join(), /바뀌지 않았는지/);
});

test('금액이 없는 표는 읽되 확인을 부탁함', () => {
  const ts = read(`
체결일        종목명          구분    수량      단가
2026.12.03    삼성전자        매수      10    71,500
2026.12.04    TIGER 미국배당  매수      12    11,000`);
  assert.deepEqual(brief(ts), ['buy 2026-12-03 삼성전자 10 71500 false', 'buy 2026-12-04 TIGER 미국배당 12 11000 false']);
  assert.match(ts[0].notes.join(), /견줘 보지 못했어요/);
});

test('한 줄 목록, 시각이 섞인 화면', () => {
  assert.deepEqual(brief(read(`
삼성전자    매수 10주    71,500원
2026.12.03 14:22:10
카카오    매도 2주    45,000원
2026.12.05 09:01:33`)), ['buy 2026-12-03 삼성전자 10 71500 false', 'sell 2026-12-05 카카오 2 45000 false']);
});

test('달러 거래', () => {
  const ts = read(`
해외주식 체결내역
애플                     매수
2026-12-04
체결수량                  3주
체결단가              $198.42
체결금액              $595.26
SCHD                     매도
2026-12-05
체결수량                 40주
체결단가               $27.86
체결금액              $1114.4`);
  assert.deepEqual(brief(ts), ['buy 2026-12-04 애플 3 198.42 true', 'sell 2026-12-05 SCHD 40 27.86 true']);
  assert.ok(ts.every((t) => t.cur === 'USD'));
});

test('금액이 안 맞으면 알려 주고, 빠진 수량은 금액으로 채움', () => {
  const [a] = read('2026.12.03\n삼성전자    매수\n수량    10주\n단가    77,500원\n거래금액    715,000원');
  assert.deepEqual([a.sure, a.notes[0]], [false, '수량×단가가 화면의 금액과 달라요.']);
  const [b] = read('2026.12.03\n삼성전자    매수\n단가    71,500원\n거래금액    715,000원');
  assert.deepEqual([b.qty, b.sure], [10, false]);
});

test('배당, 이체, 취소', () => {
  const ts = read(`
2026.12.10
배당금 입금    삼성전자
입금액    12,345원
2026.12.11
은행 이체    500,000원
2026.12.12
카카오    매수 취소
수량    10주
단가    45,000원`);
  assert.deepEqual(ts.map((t) => [t.type, t.stock, t.amount ?? t.qty, t.void]), [['div', '삼성전자', 12345, false], ['buy', '카카오', 10, true]]);
});

test('거래가 아닌 사진', () => {
  assert.deepEqual(read('오늘 저녁 메뉴\n김치찌개    9,000원\n감사합니다'), []);
  assert.deepEqual(parseTrades([], { today: '2027-01-01' }), []);
});

test('날짜·숫자·종목명 조각', () => {
  assert.equal(findDate('26.12.03', '2027-01-01').date, '2026-12-03');
  assert.equal(findDate('2026년 2월 30일', '2027-01-01'), null);
  assert.equal(findDate('12,345', '2027-01-01'), null);
  assert.equal(readings('1624,000', 'amount', false)[0], 1624000);
  assert.equal(readings('0.5', 'qty', true)[0], 0.5);
  assert.equal(matchName('삼성전기', knownNames()).name, '삼성전기');
  assert.equal(matchName('삼성전자우', knownNames()).name, '삼성전자우');
  assert.equal(matchName('카카오페이', knownNames()), null);
  assert.deepEqual(matchName('005930', knownNames()), { name: '삼성전자', fixed: false });
});

/* ---------- 잔고 화면 ---------- */
const { parseHoldings, looksHeld } = await import('../scan-hold.js');
const { COMMON } = await import('../scan-names.js');
const hold = (txt) => parseHoldings(screen(txt), { names: [...knownNames(), ...COMMON], today: '2027-01-01' }).map((t) => [t.stock, t.qty, Math.round(t.price * 100) / 100, t.now, t.sure].join(' '));

test('잔고 표: 위쪽 합계는 빼고, 비용이 든 평균단가 대신 매입금액을 씀', () => {
  const txt = `
전체    담보    체결    평가    일지    예수금
매입금액      2,000,000    평가손익      -404,000
평가금액      1,596,000    수익률(%)       -20.20
매매비용      통합    합산    개별
   종목명            평가손익      평가금액       현재가
주문가능  보유수량   수익률(%)     매입금액      WHEEL
삼성전자             -404,000     1,596,000      80,000
    20        20       -20.20     2,000,000     100,200`;
  assert.equal(looksHeld(screen(txt)), true);
  assert.deepEqual(hold(txt), ['삼성전자 20 100000 80000 true']);
});

test('잔고 표: 이익 난 종목, 여러 종목, 숫자가 든 이름', () => {
  assert.deepEqual(hold(`
   종목명            평가손익      평가금액       현재가
주문가능  보유수량   수익률(%)     매입금액      평균단가
카카오                 50,000       550,000      55,000
    10        10        10.00       500,000      50,000
KODEX 200            -100,000       900,000      30,000
     0        30       -10.00     1,000,000      33,333`), ['카카오 10 50000 55000 true', 'KODEX 200 30 33333.33 30000 true']);
});

test('잔고: 부호를 놓쳐도 수익률로 방향을 앎', () => {
  assert.deepEqual(hold(`
종목명            손익       평가금액    매입금액
보유수량        수익률(%)     현재가     평균단가
기아             404,000    1,596,000    2,000,000
20                 20.20       79,800      100,000`), ['기아 20 100000 79800 true']);
});

test('잔고: 이름표가 옆에 붙은 카드형과 목록형', () => {
  assert.deepEqual(hold(`
보유주식 잔고
카카오
보유수량        10주
평균단가        50,000원
현재가          55,000원
매입금액        500,000원
평가금액        550,000원
평가손익        +50,000원
수익률          +10.00%`), ['카카오 10 50000 55000 true']);
  assert.deepEqual(hold(`
내 주식 평가금액 수익률 보유수량
카카오                    550,000원
10주              +50,000원 (10.0%)
삼성전자                  630,000원
9주               -70,000원 (10.0%)`), ['카카오 10 50000  false', '삼성전자 9 77777.78  false']);
});

test('달러 잔고', () => {
  const [t] = parseHoldings(screen(`
종목명        보유수량    평균단가    현재가
매입금액      평가금액    평가손익    수익률
애플                 3     $190.00    $200.00
$570.00        $600.00      $30.00      5.26%`), { names: knownNames(), today: '2027-01-01' });
  assert.deepEqual([t.stock, t.cur, t.qty, t.price, t.now, t.sure], ['애플', 'USD', 3, 190, 200, true]);
});

test('거래내역은 잔고로 보지 않음', () => {
  assert.equal(looksHeld(screen('거래일자    종목명    거래단가\n구분    거래수량    거래금액\n2026/12/03    삼성전자    71,500\n매수    10    715,000')), false);
});

test('종목명 바로잡기', () => {
  const names = [...knownNames(), ...COMMON], f = (t) => matchName(t, names)?.name ?? null;
  assert.deepEqual(['5\\하이닉스', 'ㄴㅇ화학', '텔레콤', '110현대중공업', 'Ｌㅇ에너지솔루션', 'TIGER 미국5&0500'].map(f), ['SK하이닉스', 'LG화학', 'SK텔레콤', 'HD현대중공업', 'LG에너지솔루션', 'TIGER 미국S&P500']);
  assert.deepEqual(['KODEX 300', '없는회사', '홀딩스', '삼성전기'].map(f), [null, null, null, '삼성전기']);
});

test('잔고: 머리글과 어긋나도 수익률로 산 금액과 지금 금액을 가림', () => {
  assert.deepEqual(hold(`
종목명            손익       평가금액    현재가
보유수량        수익률(%)    매입금액    평균단가
기아             181,775    2,024,825    36,815
55                  8.98    2,206,600    40,120`), ['기아 55 36815 40120 true']);
});

test('잔고: 방향을 알 수 없으면 맞다고 하지 않음', () => {
  const [t] = parseHoldings(screen(`
평가손익  평가금액  매입금액 안내
기아             181,775    2,024,825    36,815
55                          2,206,600    40,120`), { names: knownNames(), today: '2027-01-01' });
  assert.equal(t.sure, false);
});

test('거래내역 속 증권사 이름은 종목이 아님', () => {
  const t = parseTrades(screen(`
키움증권
2026.12.03
삼성전자    매수
10주    71,500원
715,000원`), { names: [...knownNames(), ...COMMON], today: '2027-01-01' });
  assert.deepEqual(t.map((x) => [x.stock, x.type, x.qty, x.price]), [['삼성전자', 'buy', 10, 71500]]);
});

test('여러 번 읽은 조각으로 이름 맞추기', async () => {
  const { betterName } = await import('../scan-parse.js'), names = [...knownNames(), ...COMMON];
  assert.equal(betterName(['1668 미국 &P500', 'GER'], names).stock, 'TIGER 미국S&P500');
  assert.equal(betterName(['TIGERDIZ S&P500', 'ㅁ 미국 S&P500'], names).stock, 'TIGER 미국S&P500');
  assert.equal(betterName(['TIGER 미국 100', 'TIGER 미국 S&P500'.replace('S&P500', '300')], names).unknown, true);
});

test('잡티가 ~로 읽혀도 거래를 버리지 않고, 조회 기간은 거래로 보지 않음', () => {
  const rows = (a) => `${a}\n2026.12.21  카카오  매도  5  41,500  207,500`;
  for (const a of ['2026.12.28  삼성전자  매수  10 ~~ 70,000  700,000', '2026.12.28 ~  삼성전자  매수  10  70,000  700,000']) {
    assert.deepEqual(brief(read(rows(a))), ['buy 2026-12-28 삼성전자 10 70000 true', 'sell 2026-12-21 카카오 5 41500 true']);
  }
  for (const a of ['2026.12.01 ~ 12.31  매수', '2026.12.01 ~ 2026.12.31', '2026.12.01(화) ~ 오늘  전체', '1개월  ~ 2026.12.31', '20261201 ~ 20261231 매수']) {
    assert.deepEqual(brief(read(rows(a))), ['sell 2026-12-21 카카오 5 41500 true']);
  }
});

test('날짜를 못 읽은 줄에 앞 거래의 날짜를 넣으면 알려 주고, 날짜 머리글이면 알리지 않음', () => {
  const doubt = (txt) => read(txt).map((t) => [t.date, t.notes.some((n) => /앞 거래의 날짜/.test(n))]);
  assert.deepEqual(doubt('2026.12.28  삼성전자  매수  10  70,000  700,000\n카카오  매도  5  41,500  207,500'), [['2026-12-28', false], ['2026-12-28', true]]);
  assert.deepEqual(doubt('2026.12.28\n삼성전자  매수  10  70,000  700,000\n카카오  매도  5  41,500  207,500'), [['2026-12-28', false], ['2026-12-28', false]]);
});
