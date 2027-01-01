// 화면과 무관한 계산·형식 변환 모음. (tests/calc.test.mjs 로 검증)

const KNOWN_CODES = {
  '005930': '삼성전자', '005935': '삼성전자우', '000660': 'SK하이닉스', '373220': 'LG에너지솔루션',
  '207940': '삼성바이오로직스', '005380': '현대차', '000270': '기아', '068270': '셀트리온',
  '035420': 'NAVER', '035720': '카카오', '005490': 'POSCO홀딩스', '105560': 'KB금융',
  '055550': '신한지주', '086790': '하나금융지주', '316140': '우리금융지주', '012330': '현대모비스',
  '051910': 'LG화학', '006400': '삼성SDI', '028260': '삼성물산', '066570': 'LG전자', '003550': 'LG',
  '032830': '삼성생명', '000810': '삼성화재', '017670': 'SK텔레콤', '030200': 'KT', '033780': 'KT&G',
  '015760': '한국전력', '096770': 'SK이노베이션', '034730': 'SK', '009150': '삼성전기',
  '012450': '한화에어로스페이스', '042660': '한화오션', '329180': 'HD현대중공업',
  '034020': '두산에너빌리티', '011200': 'HMM', '024110': '기업은행', '069500': 'KODEX 200',
  '138040': '메리츠금융지주', '010130': '고려아연', '003670': '포스코퓨처엠', '247540': '에코프로비엠',
  '086520': '에코프로', '090430': '아모레퍼시픽', '259960': '크래프톤', '323410': '카카오뱅크',
};

const KNOWN_US = {
  AAPL: '애플', TSLA: '테슬라', NVDA: '엔비디아', MSFT: '마이크로소프트', GOOGL: '알파벳', AMZN: '아마존', META: '메타',
  NFLX: '넷플릭스', AMD: 'AMD', INTC: '인텔', KO: '코카콜라', PEP: '펩시코', JNJ: '존슨앤드존슨', PLTR: '팔란티어', AVGO: '브로드컴',
  SPY: 'SPY', VOO: 'VOO', IVV: 'IVV', QQQ: 'QQQ', QQQM: 'QQQM', SCHD: 'SCHD', JEPI: 'JEPI', JEPQ: 'JEPQ', TQQQ: 'TQQQ', SOXL: 'SOXL', SOXX: 'SOXX', DIA: 'DIA', VTI: 'VTI', TLT: 'TLT',
};
const US_NAMES = new Set(Object.values(KNOWN_US));

export const TYPE_NAME = { buy: '매수', sell: '매도', div: '배당', note: '노트' };
export const DEFAULT_SETTINGS = { feeOn: false, feeRate: 0.015, taxRate: 0.2, usFeeRate: 0.25, fontSize: 'normal' };

/* ---------- 형식 ---------- */
const r6 = (n) => Math.round(n * 1e6) / 1e6;
export const fmt = (n, digits = 0) =>
  (Math.round(n * 10 ** digits) / 10 ** digits || 0).toLocaleString('ko-KR', { maximumFractionDigits: digits });
export const won = (n) => fmt(n) + '원';
export const signedWon = (n) => {
  const v = Math.round(n);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v)) + '원';
};
const usdAbs = (n) => '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (n) => Math.round(n * 100) / 100 || 0;
export const usd = (n) => (cents(n) < 0 ? '−' : '') + usdAbs(cents(n));
export const signedUsd = (n) => (cents(n) > 0 ? '+' : '') + usd(n);
/** 통화에 맞춰 '원' 또는 '$'로 적는다 */
export const cash = (n, cur) => (cur === 'USD' ? usd(n) : won(n));
export const signedCash = (n, cur) => (cur === 'USD' ? signedUsd(n) : signedWon(n));
export const qtyText = (n) => fmt(n, 6) + '주';
export const pct = (r) => {
  const v = Math.round(r * 10000) / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), 2) + '%';
};

/** 12,345,000 → "1,234만 5,000원" */
export function hangulWon(n) {
  let v = Math.round(Math.abs(n));
  if (v < 10000) return fmt(v) + '원';
  const eok = Math.floor(v / 1e8); v -= eok * 1e8;
  const man = Math.floor(v / 1e4); v -= man * 1e4;
  return [eok && fmt(eok) + '억', man && fmt(man) + '만', v && fmt(v)].filter(Boolean).join(' ') + '원';
}
/** 달력 칸·그래프 눈금용 짧은 금액 */
export function shortWon(n) {
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e8) return s + fmt(a / 1e8, a >= 1e9 ? 0 : 1) + '억';
  if (a >= 1e4) return s + fmt(a / 1e4, a >= 1e5 ? 0 : 1) + '만';
  return s + fmt(a);
}

/** 좁은 달력 칸에서는 1,000만 원부터 '1.2천만'처럼 더 짧게 적는다 */
export const dayWon = (n) => (n >= 9.95e7 && n < 1e8 ? '1억' : n >= 9.995e6 && n < 1e8 ? fmt(n / 1e7, 1) + '천만' : shortWon(n));

export function parseNum(v) {
  const s = String(v ?? '').replace(/[,\s원주₩$]/g, '').replace('−', '-');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Number(s);
}
export function parseDate(v) {
  const m = String(v ?? '').trim().match(/^(\d{4})\D{1,2}(\d{1,2})\D{1,2}(\d{1,2})\D*$/)
    || String(v ?? '').trim().match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** 기기 시간 기준 오늘 (UTC로 계산하면 한국의 오전에 하루 밀린다) */
export function today(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function resolveStock(input) {
  const s = String(input ?? '').trim().replace(/\s+/g, ' ');
  return KNOWN_CODES[s.replace(/^A(?=\d{6}$)/i, '')] || (Object.hasOwn(KNOWN_US, s.toUpperCase()) ? KNOWN_US[s.toUpperCase()] : s);
}
/** 캡처에서 읽은 종목명을 맞춰 볼 때 쓰는 이름들 */
export const knownNames = () => [...Object.values(KNOWN_CODES), ...Object.values(KNOWN_US)];
export const isKnownUs = (input) => US_NAMES.has(resolveStock(input));
export const stockKey = (name, cur) => String(name).replace(/\s+/g, '').toLowerCase() + (cur === 'USD' ? '|usd' : '');
export const keyOf = (r) => stockKey(r.stock, r.cur);

/* ---------- 찾기와 계좌 이름 ---------- */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'];
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const plain = (s) => String(s).replace(/\s+/g, '').toLowerCase();
const split = (s, first) => [...plain(s)].map((c) => {
  const n = c.charCodeAt(0) - 0xac00; if (n < 0 || n > 11171) return c;
  return first ? CHO[Math.floor(n / 588)] : CHO[Math.floor(n / 588)] + JUNG[Math.floor(n % 588 / 28)] + JONG[n % 28];
}).join('');
/** 글자를 다 치기 전에도 찾는다: '박채원'은 '박ㅊ', '박채', '박챙'(치는 중), 'ㅂㅊㅇ'으로 모두 나온다. */
export const finds = (text, query) => String(query).split(/\s+/).filter(Boolean).every((w) => (/^[ㄱ-ㅎ]+$/.test(w) ? split(text, true).includes(w) : split(text).includes(split(w))));
/** '박채원 키움' → '박채원'. 이름을 나눠 적지 않았으면 전체를 쓴다. */
export const ownerOf = (account) => (account === '기본 계좌' ? account : account.trim().split(/\s+/)[0]);
/** 띄어쓰기만 다른 계좌가 이미 있으면 그 이름을 쓴다. '박채원키움'과 '박채원 키움'이 갈라지지 않게 한다. */
export const sameAccount = (name, list) => { const s = String(name).trim().replace(/\s+/g, ' ') || '기본 계좌'; return list.find((a) => a === s) || list.find((a) => plain(a) === plain(s)) || s; };
/** 고른 계좌를 짧게 부르는 말 */
export function accountsText(picked, all) {
  if (!picked.length) return `전체 계좌 ${all.length}개`;
  if (picked.length === 1) return picked[0];
  const o = [...new Set(picked.map(ownerOf))];
  return `${o.length > 2 ? `${o[0]} 외 ${o.length - 1}명` : o.join('·')} 계좌 ${picked.length}개`;
}

/* ---------- 계산 ---------- */
// 모든 금액은 거래 통화(원 또는 달러)로 계산하고, 이름 끝이 K인 값은 거래한 날 환율로 바꾼 원화다.
export const isUsd = (r) => r.cur === 'USD';
const fxOf = (r) => (isUsd(r) ? r.fx : 1);
const roundCur = (n, r) => (isUsd(r) ? Math.round(r6(n * 100)) / 100 : Math.round(n));
export const divWon = (r) => Math.round(r.amount * fxOf(r));

export function autoFee(rec, settings) {
  const amount = rec.qty * rec.price, us = isUsd(rec);
  return {
    fee: rec.fee ?? (us ? Math.floor(r6(amount * settings.usFeeRate)) / 100 : Math.floor(r6(amount * settings.feeRate / 100))),
    tax: rec.type === 'sell' ? rec.tax ?? (us ? 0 : Math.floor(r6(amount * settings.taxRate / 100))) : 0,
  };
}

const newPos = () => ({ qty: 0, cost: 0, fees: 0, bought: 0, realized: 0, div: 0, costK: 0, feesK: 0, boughtK: 0, realizedK: 0, divK: 0 });

/**
 * 전체 기록을 날짜순으로 훑어 종목·계좌별 이동평균 단가와 실현손익을 낸다.
 * 평균단가는 증권사처럼 계좌별로 따로 계산하고, 종목 합계는 계좌를 더한 값이다.
 */
export function compute(records, settings = DEFAULT_SETTINGS, prices = {}, usdRate = null) {
  const stocks = new Map();
  const results = new Map(); // 매도 기록 id → 결과
  const sells = [];

  const groups = new Map();
  const ordered = records.filter((r) => r.type !== 'note')
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt));

  for (const r of ordered) {
    const key = keyOf(r);
    if (!stocks.has(key)) stocks.set(key, { key, name: r.stock, cur: isUsd(r) ? 'USD' : 'KRW', accounts: new Map(), lastDate: r.date });
    const s = stocks.get(key);
    s.lastDate = r.date;
    if (!s.accounts.has(r.account)) s.accounts.set(r.account, newPos());
    const pos = s.accounts.get(r.account);
    if (r.type !== 'div') s.traded = true;
    if (r.type === 'div') { pos.div += r.amount; pos.divK += divWon(r); continue; }
    const gk = JSON.stringify([key, r.account]);
    if (!groups.has(gk)) groups.set(gk, { pos, key, queue: [] });
    groups.get(gk).queue.push(r);
  }

  for (const { pos, key, queue } of groups.values()) {
    while (queue.length) {
      // 같은 날 매도를 먼저 적고 매수를 나중에 적은 경우, 그날의 매수부터 반영한다.
      const day = queue[0].date;
      let i = 0;
      while (i < queue.length && queue[i].date === day && queue[i].type === 'sell' && queue[i].qty > pos.qty) i++;
      if (i >= queue.length || queue[i].date !== day) i = 0;
      const r = queue.splice(i, 1)[0], fx = fxOf(r);
      const { fee, tax } = settings.feeOn ? autoFee(r, settings) : { fee: 0, tax: 0 };

      if (r.type === 'buy') {
        const amount = r.qty * r.price;
        pos.qty = r6(pos.qty + r.qty);
        pos.cost += amount; pos.costK += amount * fx;
        pos.fees += fee; pos.feesK += fee * fx;
        pos.bought += amount; pos.boughtK += amount * fx;
        continue;
      }
      const known = Math.min(r.qty, pos.qty);
      const res = { id: r.id, key, date: r.date, stock: r.stock, cur: isUsd(r) ? 'USD' : 'KRW', excess: r6(r.qty - known), profit: null, profitK: null, rate: null, avg: null };
      if (known > 0) {
        const all = known === pos.qty, part = all ? 1 : known / pos.qty;
        const cost = pos.cost * part, buyFee = pos.fees * part;
        res.avg = pos.cost / pos.qty;
        // 매수 기록이 없는 수량은 원가를 알 수 없어 손익에서 뺀다.
        const got = known * r.price - (fee + tax) * (known / r.qty);
        res.profit = roundCur(got - cost - buyFee, r);
        res.profitK = Math.round(got * fx - (pos.costK + pos.feesK) * part);
        res.rate = cost + buyFee > 0 ? res.profit / (cost + buyFee) : null;
        pos.qty = r6(pos.qty - known);
        for (const f of ['cost', 'fees', 'costK', 'feesK']) pos[f] = all ? 0 : pos[f] * (1 - part);
        pos.realized += res.profit; pos.realizedK += res.profitK;
      }
      results.set(r.id, res);
      sells.push(res);
    }
  }

  const total = { cost: 0, value: 0, realized: 0, div: 0, priced: 0, holding: 0, usdCost: 0, usdRealized: 0, usdDiv: 0 };
  for (const s of stocks.values()) {
    const us = isUsd(s);
    Object.assign(s, newPos());
    for (const p of s.accounts.values()) for (const f of Object.keys(newPos())) s[f] += p[f];
    s.qty = r6(s.qty);
    s.avg = s.qty > 0 ? s.cost / s.qty : null;
    s.price = prices[s.key]?.price ?? null;
    s.priceDate = prices[s.key]?.date ?? null;
    const priced = s.qty > 0 && s.price != null && (!us || usdRate > 0);
    s.value = priced ? s.qty * s.price : s.cost;
    s.valueK = priced ? s.value * (us ? usdRate : 1) : s.costK;
    s.unrealized = priced ? s.value - s.cost : null;
    s.unrealizedK = priced ? s.valueK - s.costK : null;
    const hasResult = priced || s.div > 0 || sells.some((x) => x.key === s.key && x.profit != null);
    s.rate = hasResult && s.bought > 0 ? (s.realized + s.div + (s.unrealized ?? 0)) / s.bought : null;
    s.rateK = hasResult && s.boughtK > 0 ? (s.realizedK + s.divK + (s.unrealizedK ?? 0)) / s.boughtK : null;
    total.cost += s.costK; total.value += s.valueK; total.realized += s.realizedK; total.div += s.divK;
    if (us) { total.usdCost += s.cost; total.usdRealized += s.realized; total.usdDiv += s.div; }
    if (s.qty > 0) { total.holding++; if (priced) total.priced++; }
  }
  for (const s of stocks.values()) s.weight = s.qty > 0 && total.value > 0 ? s.valueK / total.value : null;
  return { stocks, results, sells, total };
}

/** mode: 'month' (year의 1~12월) | 'year' (기록이 있는 모든 해) */
export function periodStats(records, result, mode, year, now = today()) {
  const divs = records.filter((r) => r.type === 'div');
  let keys;
  if (mode === 'month') keys = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  else {
    const ys = [...result.sells, ...divs].map((r) => +r.date.slice(0, 4));
    const end = Math.max(+now.slice(0, 4), ...ys), start = Math.min(end, ...ys);
    keys = Array.from({ length: end - start + 1 }, (_, i) => String(start + i));
  }
  const len = keys[0].length;
  const idx = new Map(keys.map((k, i) => [k, i]));
  const realized = keys.map(() => 0), dividend = keys.map(() => 0);
  const inRange = [];
  for (const s of result.sells) {
    const i = idx.get(s.date.slice(0, len));
    if (i == null || s.profitK == null) continue;
    realized[i] += s.profitK; inRange.push(s);
  }
  for (const d of divs) { const i = idx.get(d.date.slice(0, len)); if (i != null) dividend[i] += divWon(d); }
  let sum = 0;
  const cumulative = realized.map((v, i) => { sum += v; return keys[i] > now.slice(0, len) ? null : sum; });
  const wins = inRange.filter((s) => s.profitK > 0), losses = inRange.filter((s) => s.profitK < 0);
  const pick = (a, f) => a.reduce((m, s) => (!m || f(s.profitK, m.profitK) ? s : m), null);
  return {
    keys, realized, dividend, cumulative,
    count: inRange.length, wins: wins.length, losses: losses.length,
    winRate: inRange.length ? wins.length / inRange.length : null,
    best: pick(wins, (a, b) => a > b), worst: pick(losses, (a, b) => a < b),
    realizedSum: sum, dividendSum: dividend.reduce((a, b) => a + b, 0),
  };
}

/* ---------- 파일 ---------- */
const CSV_HEAD = ['날짜', '구분', '계좌', '종목', '수량', '단가', '금액', '통화', '환율', '수수료', '세금', '메모', '기록번호'];

export function toCSV(records) {
  const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = records.filter((r) => r.type !== 'note')
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))
    .map((r) => [r.date, TYPE_NAME[r.type], r.account, r.stock, r.qty ?? '', r.price ?? '',
      r.type === 'div' ? r.amount : r6(r.qty * r.price), isUsd(r) ? 'USD' : 'KRW', r.fx ?? '', r.fee ?? '', r.tax ?? '', r.memo || '', r.id]);
  return '\ufeff' + [CSV_HEAD, ...rows].map((r) => r.map((v) => q(String(v))).join(',')).join('\r\n') + '\r\n';
}

export function parseCSVRows(text) {
  const src = text.replace(/^\ufeff/, '');
  const sep = (src.split(/\r?\n/, 1)[0].match(/\t/) ? '\t' : ',');
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.replace(/\r$/, ''));
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** → { records, errors:[{line, why}] }. 헤더 이름으로 칸을 찾으므로 순서는 달라도 된다. */
export function fromCSV(text, makeId, now = Date.now()) {
  const [head = [], ...rows] = parseCSVRows(text);
  const names = head.map((h) => h.trim());
  const col = (...alts) => names.findIndex((h) => alts.includes(h));
  const c = {
    date: col('날짜', '일자', '거래일', '거래일자'), type: col('구분', '거래구분'), account: col('계좌', '계좌명'),
    stock: col('종목', '종목명', '종목코드'), qty: col('수량', '거래수량'), price: col('단가', '거래단가', '가격'),
    amount: col('금액', '배당금', '거래금액'), cur: col('통화', '통화코드'), fx: col('환율', '적용환율'), fee: col('수수료'), tax: col('세금'), memo: col('메모'), id: col('기록번호'),
  };
  if (c.date < 0 || c.type < 0 || c.stock < 0) throw new Error('첫 줄에 날짜·구분·종목 칸이 있어야 해요.');
  const records = [], errors = [];
  rows.forEach((row, i) => {
    const get = (k) => (c[k] < 0 ? '' : (row[c[k]] ?? '').trim());
    const type = Object.keys(TYPE_NAME).find((t) => t !== 'note' && get('type').includes(TYPE_NAME[t]));
    const rec = {
      id: get('id') || makeId(), type, date: parseDate(get('date')), account: get('account') || '기본 계좌',
      stock: resolveStock(get('stock')), memo: get('memo'), photos: [], createdAt: now + i, updatedAt: now,
    };
    if (/USD|달러|\$/i.test(get('cur'))) { rec.cur = 'USD'; rec.fx = parseNum(get('fx')); }
    if (type === 'div') rec.amount = parseNum(get('amount'));
    else {
      rec.qty = parseNum(get('qty')); rec.price = parseNum(get('price'));
      for (const f of ['fee', 'tax']) { const v = parseNum(get(f)); if (v != null) rec[f] = v; }
    }
    const why = invalidReason(rec) || (rec.date > today() ? '오늘보다 뒤의 날짜예요' : null);
    if (why) errors.push({ line: i + 2, why }); else records.push(rec);
  });
  return { records, errors };
}

const sameIn = (keys) => (a, b) => keys.every((k) => (a[k] ?? '') === (b[k] ?? ''));
const sameDeal = (a, b) => keyOf(a) === keyOf(b) && sameIn(['type', 'date', 'account', 'qty', 'price', 'amount', 'fx'])(a, b);
/** 캡처로 읽은 거래가 이미 적은 거래인지: 환율은 캡처에 없으므로 견주지 않는다 */
export const sameTrade = (a, b) => keyOf(a) === keyOf(b) && sameIn(['type', 'date', 'account', 'qty', 'price', 'amount'])(a, b);
const sameAll = sameIn(['type', 'date', 'account', 'stock', 'qty', 'price', 'amount', 'cur', 'fx', 'fee', 'tax', 'memo']);
/**
 * 표에서 읽은 기록을 지금 기록에 합친다. 기록번호가 없던 줄(noId)은 같은 거래가 이미 있으면 건너뛴다.
 * 같은 거래가 파일에 두 번, 지금 기록에 한 번 있으면 한 번만 더한다.
 * 엑셀에서 줄을 복사하면 기록번호까지 복사된다. 번호가 겹치면 한 줄(내용이 그대로인 줄, 없으면 첫 줄)만 원래 기록으로 보고 나머지는 새 거래로 넣는다.
 */
export function mergeCSV(current, incoming, noId, makeId) {
  const now = new Map(current.map((r) => [r.id, r])), owner = new Map();
  for (const r of incoming) { const old = now.get(r.id), had = owner.get(r.id); if (!had || (old && !sameAll(old, had) && sameAll(old, r))) owner.set(r.id, r); }
  noId = new Set(noId);
  incoming = incoming.map((r) => { if (owner.get(r.id) === r) return r; const id = makeId(); noId.add(id); return { ...r, id }; });
  const named = new Set(incoming.filter((r) => !noId.has(r.id)).map((r) => r.id));
  const left = current.filter((r) => r.type !== 'note' && !named.has(r.id));
  let added = 0, changed = 0, skipped = 0;
  for (const r of incoming) {
    const old = now.get(r.id);
    if (old) {
      if (sameAll(old, r)) continue;
      changed++; now.set(r.id, { ...r, photos: old.photos, createdAt: old.createdAt }); continue;
    }
    const i = noId.has(r.id) ? left.findIndex((x) => sameDeal(x, r)) : -1;
    if (i >= 0) { left.splice(i, 1); skipped++; continue; }
    added++; now.set(r.id, r);
  }
  return { records: [...now.values()], added, changed, skipped };
}

export function invalidReason(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return '형식이 달라요';
  if (!Object.hasOwn(TYPE_NAME, r.type)) return '구분(매수/매도/배당)을 알 수 없어요';
  if (typeof r.date !== 'string' || parseDate(r.date) !== r.date || r.date < '1950' || r.date > '2100') return '날짜가 올바르지 않아요';
  if (r.type === 'note') return null;
  if (typeof r.stock !== 'string' || !r.stock) return '종목이 비어 있어요';
  const pos = (v) => Number.isFinite(v) && v > 0;
  if (r.cur != null && r.cur !== 'USD') return '통화를 알 수 없어요';
  if (isUsd(r) && !pos(r.fx)) return '달러 거래의 환율이 비어 있어요';
  if (r.type === 'div') return pos(r.amount) ? null : '배당금이 올바르지 않아요';
  if (!pos(r.qty)) return '수량이 올바르지 않아요';
  if (!Number.isFinite(r.price) || r.price < 0) return '단가가 올바르지 않아요';
  for (const f of ['fee', 'tax']) if (r[f] != null && !(Number.isFinite(r[f]) && r[f] >= 0)) return '수수료·세금이 올바르지 않아요';
  return null;
}

/** 백업 파일의 기록을 앱이 쓰는 모양으로만 추린다. */
export function cleanRecord(r, now = Date.now()) {
  const o = {
    id: r.id, type: r.type, date: r.date, memo: String(r.memo ?? ''),
    photos: Array.isArray(r.photos) ? r.photos.filter((p) => typeof p === 'string') : [],
    createdAt: Number(r.createdAt) || now, updatedAt: Number(r.updatedAt) || now,
  };
  if (r.type === 'note') return o;
  o.account = String(r.account || '기본 계좌'); o.stock = r.stock;
  if (isUsd(r)) { o.cur = 'USD'; o.fx = r.fx; }
  for (const f of r.type === 'div' ? ['amount'] : ['qty', 'price', 'fee', 'tax']) if (r[f] != null) o[f] = r[f];
  return o;
}
