// 캡처에서 읽은 글자를 거래로 묶는다. 화면과 무관한 순수 함수. (tests/scan.test.mjs 로 검증)
// 증권사마다 배치가 달라서, 묶는 방법 몇 가지를 모두 해 보고 가장 말이 되는 결과를 고른다.
// 글자 읽기는 틀릴 수 있으므로 「수량 × 단가 = 금액」이 맞는지를 늘 함께 알려 준다.
import { resolveStock, isKnownUs, parseDate } from './calc.js';

const LABELS = [
  ['fee', /^(?:매매|거래)?수수료/], ['fee', /^(?:제세금|거래세|세금|제비용)/],
  ['qty', /^(?:체결|거래|주문|매매|매수|매도|보유)?수량/],
  ['net', /^(?:정산|실수령|입금|세후)\s?금?액?(?=[\s:]|$|\d)/],
  ['amount', /^(?:총\s?)?(?:체결|거래|주문|매매|매수|매도|배당|약정)?\s?금액/],
  ['price', /^(?:(?:체결|거래|주문|매매|매수|매도|평균|약정)\s?)?(?:단가|가격|체결가|평균가)|^(?:체결가|매수가|매도가|주문가|평균가|주당|1주당)/],
];
// 종목명이 아닌 말. 이 말들을 지우고도 글자가 남는 칸만 종목명으로 본다.
const NOISE = /체결일자|체결일|거래일자|거래일|매매일|주문일|일자|날짜|시간|종목명|종목코드|종목|구분|거래내역|체결내역|주문내역|매매내역|거래|체결|주문|매매|내역|조회|완료|상세|전체|기간|최근|개월|미국주식|해외주식|국내주식|국내|해외|주식|현금|신용|융자|보통가?|지정가|시장가|정규장|시간외|장전|장후|오전|오후|원화|외화|달러|통화|환율|입금|출금|이체|합계|총액|총|합|계좌번호|계좌|증권사?|투자증권|예수금|잔고|순서|정렬|최신순|과거순|검색|설정|더보기|확인|취소|닫기|이전|다음|[월화수목금토일]요일|KRX|NXT|SOR|LTE|5G|USD|KRW|배당금|분배금|배당/g;
/** 낱말 전체가 위의 말들로만 이뤄졌을 때만 지운다. '미국배당다우존스' 같은 이름을 깎지 않는다. */
export const dropNoise = (s) => s.split(/\s+/).filter((w) => w.replace(NOISE, '').replace(/[^0-9A-Za-z가-힣&]/g, '')).join(' ');
const squash = (s) => s.replace(/[^0-9A-Za-z가-힣&]/g, '').toLowerCase();
const BUY = /[매메마][수슈][^가-힣]?|구매|매입(?!금|가|단|평)/, SELL = /[매메마][도토]|판매/, DIV = /(^|\s)(?:현금|주식|ETF)?(?:배당금?|분배금)(?=입금|지급|\s|$)/;
const SKIP = /이체|환전|이자|공모|대체입고|대체출고/;
const VOID = /취소|미체결|거부|실패/;
const MONTHDAY = '(0?[1-9]|1[0-2])', DAY = '(0?[1-9]|[12]\\d|3[01])';
const FULL = new RegExp(`(20\\d\\d)\\s?[.\\-/년]\\s?${MONTHDAY}\\s?[.\\-/월]\\s?${DAY}(?!\\d)\\s?[.일]?`);
const SHORT = new RegExp(`(?<![\\d.,])(2\\d)[.\\-/](0[1-9]|1[0-2])[.\\-/](0[1-9]|[12]\\d|3[01])(?!\\d)`);
const GLUED = /(?<![\d.,])(20[2-4]\d)[.\-/]?(0[1-9]|1[0-2])[.\-/]?(0[1-9]|[12]\d|3[01])(?![\d,])/;
const KOR = new RegExp(`${MONTHDAY}\\s?월\\s?${DAY}\\s?일`);
const MD = /^(0[1-9]|1[0-2])[./-](0[1-9]|[12]\d|3[01])(?=$|[\s(])/;

/** 글자에서 날짜를 찾는다. 연도가 없으면 오늘보다 뒤가 되지 않는 가장 가까운 해로 본다. */
export function findDate(text, today) {
  let m = text.match(FULL) || text.match(GLUED), y;
  if (m) y = m[1]; else if ((m = text.match(SHORT))) y = '20' + m[1];
  if (m) { const date = parseDate(`${y}-${m[2]}-${m[3]}`); return date ? { date, raw: m[0], guessed: false } : null; }
  m = text.match(KOR) || text.match(MD);
  if (!m) return null;
  const at = (yy) => parseDate(`${yy}-${m[1]}-${m[2]}`), year = +today.slice(0, 4);
  let date = at(year); if (!date || date > today) date = at(year - 1);
  return date ? { date, raw: m[0], guessed: true } : null;
}

/** 읽은 숫자 글자가 뜻할 수 있는 값들. 앞에 있을수록 그럴듯하다. */
export function readings(raw, kind, usd) {
  const s = raw.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, ''), out = [];
  const add = (v) => { if (Number.isFinite(v) && v > 0 && !out.includes(v)) out.push(v); };
  const digits = s.replace(/[.,]/g, ''), dot = s.lastIndexOf('.');
  const decimal = dot < 0 ? NaN : Number(s.slice(0, dot).replace(/[.,]/g, '') + '.' + s.slice(dot + 1));
  if (!digits) return out;
  if (kind === 'qty') {
    if (dot >= 0 && !/\.\d{3}$/.test(s)) add(decimal);
    add(Number(digits)); add(decimal);
  } else if (usd) {
    add(dot >= 0 ? decimal : Number(digits));
    if (dot < 0 && digits.length > 2) add(Number(digits) / 100); // 소수점을 놓친 경우
  } else {
    if (/[.,]\d{4}$/.test(s)) add(Number(digits.slice(0, -1))); // 끝의 '원'을 숫자로 읽은 경우
    if (dot >= 0 && !/\.\d{3}$/.test(s)) add(decimal);
    add(Number(digits)); add(decimal);
    if (digits.length > 4) add(Number(digits.slice(0, -1)));
  }
  return out;
}
const fits = (q, p, a, usd) => Math.abs(q * p - a) <= (usd ? q * 0.00501 + 0.011 : Number.isInteger(p) ? Math.min(q * 0.5, a * 0.0005) + 1 : q * 0.01 + 1);

/** 이미 아는 종목이면 그 이름으로 고친다. */
export function matchName(text, names) {
  const t = squash(text); if (!t) return null;
  const list = [...new Map(names.map((n) => [squash(n), n])).entries()].filter(([k]) => k);
  const exact = list.find(([k]) => k === t); if (exact) return { name: exact[1], fixed: false };
  const code = resolveStock(text.trim()); if (code !== text.trim()) return { name: code, fixed: false };
  // 한글은 잘 읽지만 붙어 있는 영문을 자주 틀린다('SK하이닉스' → '5\\하이닉스'). 한글이 같고 짝이 하나뿐이면 그 이름이다.
  const ko = (x) => x.replace(/[^가-힣]/g, ''), mine = ko(t);
  if (mine.length >= 2) {
    const extra = text.replace(/\s/g, '').length - mine.length, same = list.filter(([k]) => ko(k) === mine && /[a-z]/.test(k));
    if (same.length === 1 && extra <= same[0][0].length - mine.length + 2 && (mine.length >= 3 || extra > 0) && !/\d{3}/.test(same[0][0])) return { name: same[0][1], fixed: true };
  }
  // 긴 이름에서 한두 글자만 다른 경우. 숫자끼리 다르면(200과 300) 다른 종목으로 본다.
  const most = t.length >= 10 ? 2 : t.length >= 5 ? 1 : 0;
  const close = most ? list.map(([k, n]) => [[...k].reduce((d, c, i) => d + (c === t[i] ? 0 : /\d/.test(c) && /\d/.test(t[i] ?? '') ? 9 : 1), 0), k, n]).filter(([d, k]) => k.length === t.length && d <= most).sort((a, b) => a[0] - b[0]) : [];
  return close.length && close[0][0] < (close[1]?.[0] ?? 9) ? { name: close[0][2], fixed: true } : null;
}

/* ---------- 줄 → 칸 → 뜻 ---------- */
export function cellsOf(line) {
  // 엔진은 한글을 한 글자씩 떼어 주기도 한다. 줄 전체 글(line.text)에서 붙어 있던 글자는 붙인다.
  let at = 0;
  const ws = line.words.filter((w) => w.t.trim()).map((w) => {
    if (line.text == null) return { ...w, glue: false };
    const i = line.text.indexOf(w.t, at), glue = i >= 0 && i === at && at > 0;
    if (i >= 0) at = i + w.t.length;
    return { ...w, glue };
  }).sort((a, b) => a.x0 - b.x0), cells = [];
  for (const w of ws) {
    const c = cells.at(-1), h = Math.max(w.y1 - w.y0, c ? c.y1 - c.y0 : 0);
    if (c && w.x0 - c.x1 < h * 0.95) { c.text += (w.glue ? '' : ' ') + w.t; c.x1 = Math.max(c.x1, w.x1); c.y0 = Math.min(c.y0, w.y0); c.y1 = Math.max(c.y1, w.y1); c.ws.push(w); } else cells.push({ text: w.t, x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1, ws: [w] });
  }
  return cells;
}
const labelAt = (s) => { for (const [k, re] of LABELS) { const m = s.match(re); if (m) return [k, m[0]]; } return null; };

function readCell(cell, names, today) {
  const ev = []; let s = cell.text.replace(/[|｜·•]/g, ' ').trim();
  const d = findDate(s, today);
  if (d) { ev.push({ k: 'date', v: d.date, guessed: d.guessed }); s = s.replace(d.raw, ' '); }
  s = s.replace(/\(?\d{1,2}:\d{2}(:\d{2})?\)?/g, ' ').replace(/\(([월화수목금토일])\)/g, ' ').replace(/\d+\s?%/g, ' ').trim();
  // 종목명에 숫자가 들어 있을 수 있어(KODEX 200) 숫자보다 먼저 찾는다.
  const broker = /증권|^(키움|한투|미래에셋|나무|토스)$/.test(squash(s)); // '키움증권'은 대개 계좌 이름이다
  const whole = matchName(s, names);
  if (whole && !broker && /[A-Za-z가-힣]/.test(whole.name) && !labelAt(s)) { ev.push({ k: 'name', v: whole.name, fixed: whole.fixed, box: cell, rank: 2 }); return ev; }
  if (BUY.test(s) !== SELL.test(s) && !/[매메](수|도)(단가|가|수량|금액)/.test(s)) ev.push({ k: 'type', v: BUY.test(s) ? 'buy' : 'sell' });
  else if (DIV.test(s)) ev.push({ k: 'type', v: 'div' });
  let rest = '', i = 0;
  while (i < s.length) {
    const t = s.slice(i), lab = /\s/.test(s[i - 1] ?? ' ') || ev.at(-1)?.k === 'num' ? labelAt(t) : null;
    if (lab) { ev.push({ k: 'label', v: lab[0] }); i += lab[1].length; rest += ' '; continue; }
    const n = t.match(/^([$＄]\s?)?(\d{1,3}(?: \d{3})(?![\d.,])|\d[\d.,]*)\s?(주(?!당|식)|원|달러|USD|\$)?/);
    if (n && !/[A-Za-z가-힣&]$/.test(s.slice(0, i)) && !(/[A-Za-z]/.test(t[n[0].length] ?? ''))) {
      // 'TIGER 미국S&P500'처럼 이름 뒤에 단위 없이 붙은 숫자는 이름의 일부로 둔다.
      if (!n[1] && !n[3] && /[A-Za-z가-힣]/.test(dropNoise(rest).replace(BUY, '').replace(SELL, '')) && !/[.,]/.test(n[2])) { rest += n[0]; i += n[0].length; continue; }
      const unit = n[3] === '주' ? 'qty' : n[1] || n[3] ? 'money' : null;
      ev.push({ k: 'num', raw: n[2], unit, usd: !!n[1] || /달러|USD|\$/.test(n[3] || '') }); i += n[0].length; rest += ' '; continue;
    }
    rest += s[i++];
  }
  const left = dropNoise(rest.replace(/[매메마][수슈도토]|구매|매입|판매/g, ' ').replace(/[^0-9A-Za-z가-힣&.+\-() ]/g, ' ')).trim();
  if (!broker && ((left.match(/[가-힣]/g) || []).length >= 2 || /[A-Z]{2,}/.test(left))) {
    const m = matchName(left, names);
    ev.push({ k: 'name', v: m ? m.name : left, fixed: !!m?.fixed, unknown: !m, box: cell, rank: m ? 2 : 1 });
  } else if (broker && !ev.length) ev.push({ k: 'name', v: whole?.name ?? cell.text.trim(), unknown: !whole, rank: 0 });
  return ev;
}

/** '2026.12.01 ~ 12.31' 같은 조회 기간인지. 잡티가 '~'로 읽히기도 하므로 날짜에 붙어 있을 때만 보고, 구분과 금액이 함께 있으면 거래로 본다. */
function isPeriod(text, today) {
  if (!/\d[.\-/월]\s?\d{1,2}\s?[.일]?\s*(\([월화수목금토일]\))?\s*~|~\s*\d{2,4}\s?[.\-/년월]\s?\d/.test(text) || !findDate(text, today)) return false;
  return !((BUY.test(text) || SELL.test(text) || DIV.test(text)) && /\d,\d{3}|(?<!\d)(?!20\d{6}(?!\d))\d{5,}/.test(text));
}

function readLines(lines, names, today) {
  const out = []; let head = [], lastHead = -9;
  lines.forEach((line, n) => {
    const cells = cellsOf(line), text = cells.map((c) => c.text).join('  ');
    if (!cells.length) return;
    // 조회 기간, 매수·매도 고르기 탭은 거래가 아니다.
    if ((text.match(/20\d\d[.\-/]/g) || []).length > 1 || isPeriod(text, today)) return;
    if (BUY.test(text) && SELL.test(text) && !/\d/.test(text)) return;
    const labels = cells.map((c) => [c, labelAt(c.text.trim())]).filter(([, l]) => l);
    const titles = cells.filter((c) => /일자|체결일|거래일|날짜|종목|구분/.test(c.text));
    if (!/\d/.test(text) && labels.length + titles.length >= 2) { // 표의 머리글
      if (n - lastHead > 1) head = [];
      head.push(...labels.map(([c, l]) => ({ k: l[0], x0: c.x0, x1: c.x1 }))); lastHead = n; return;
    }
    const ev = []; let label = null;
    for (const c of cells) for (const e of readCell(c, names, today)) {
      if (e.k === 'label') { label = e.v; continue; }
      if (e.k === 'num') {
        const far = (h) => Math.min(Math.abs(h.x0 - c.x0), Math.abs(h.x1 - c.x1), Math.abs(h.x0 + h.x1 - c.x0 - c.x1) / 2), h = c.y1 - c.y0;
        const near = head.length ? Math.min(...head.map(far)) : Infinity;
        e.cols = near < h * 3 ? head.filter((x) => far(x) <= near + h * 0.8).map((x) => x.k) : [];
        e.k = label && !(label === 'qty' && e.unit === 'money') ? label : e.unit === 'qty' ? 'qty' : 'loose'; label = null;
      }
      ev.push(e);
    }
    out.push({ ev, text, y0: Math.min(...cells.map((c) => c.y0)), y1: Math.max(...cells.map((c) => c.y1)) });
  });
  return out;
}

/* ---------- 거래로 묶기 ---------- */
const ONCE = ['date', 'type', 'name', 'qty', 'price', 'amount'];
function group(lines, lead) {
  const recs = []; let cur = null;
  for (const l of lines) {
    if (!l.ev.length) { if (cur) { cur.text += '\n' + l.text; } continue; }
    // 종목명은 아는 이름(2) > 모르는 말(1) > 증권사 이름(0) 순으로 믿는다. 한 거래 안의 덜 믿을 이름은 흘려보낸다.
    const fresh = (e) => e.k !== 'name' || (e.rank > 0 && !(cur?.name && !cur.qty && !cur.loose.length && e.rank <= cur.name.rank && e.rank < 2));
    const has = (k) => l.ev.some((e) => e.k === k && fresh(e));
    const again = cur && ONCE.some((k) => has(k) && cur[k] && !(k === 'name' && cur.name.rank < 2 && !cur.qty && !cur.loose.length));
    if (!cur || again || (has(lead) && cur.lines > 0)) { cur = { loose: [], lines: 0, text: '', y0: l.y0, y1: l.y1 }; recs.push(cur); }
    for (const e of l.ev) { if (e.k === 'loose') cur.loose.push(e); else if (e.k === 'name') { if (!cur.name || e.rank > cur.name.rank) cur.name = e; } else cur[e.k] ??= e; }
    cur.lines++; cur.text += '\n' + l.text; cur.y1 = Math.max(cur.y1, l.y1);
  }
  // 날짜가 머리글처럼 따로 나온 것이 아니라 다른 거래의 줄에 있던 것이면, 이 거래의 날짜를 못 읽은 것일 수 있어 알려 준다.
  const inRow = new Set(lines.filter((l) => l.ev.some((e) => e.k !== 'date')).flatMap((l) => l.ev.filter((e) => e.k === 'date')));
  let date = null;
  for (const r of recs) { if (r.date) date = r.date; else if (date) { r.date = date; r.borrowed = true; r.dateDoubt = inRow.has(date); } }
  return recs;
}

function settle(r, sheetUsd, today) {
  const nums = [r.qty, r.price, r.amount, r.net, ...r.loose].filter(Boolean);
  const usd = nums.some((e) => e.usd) || (!nums.some((e) => e.unit === 'money') && (sheetUsd || (r.name && isKnownUs(r.name.v))));
  const t = { type: r.type?.v ?? null, date: r.date?.v ?? null, stock: r.name?.v ?? '', cur: usd ? 'USD' : 'KRW', qty: null, price: null, amount: null, total: null, sure: false, notes: [], y0: r.y0, y1: r.y1 };
  const used = new Set(), first = (e, k) => (e ? readings(e.raw, k, usd)[0] ?? null : null);
  if (t.type === 'div') {
    const money = r.loose.filter((e) => e.unit === 'money' || /[.,]\d{3}/.test(e.raw) || e.raw.length > 2);
    t.amount = first(r.net, 'amount') ?? first(r.amount, 'amount') ?? first(money.at(-1), 'amount');
    if (r.net == null) t.notes.push('세금을 뗀 금액인지 봐 주세요.');
  } else {
    const cand = (own, k) => (own ? [own] : r.loose).filter((e) => !(k === 'qty' && e.unit === 'money'));
    const Q = cand(r.qty, 'qty'), P = cand(r.price, 'price'), A = [...cand(r.amount, 'amount'), ...(r.net ? [r.net] : [])];
    let best = null;
    for (const q of Q) for (const p of P) for (const a of A) {
      if (q === p || p === a || q === a) continue;
      readings(q.raw, 'qty', usd).forEach((qv, i) => readings(p.raw, 'price', usd).forEach((pv, j) => readings(a.raw, 'amount', usd).forEach((av, k) => {
        if (!fits(qv, pv, av, usd)) return;
        // 수량·단가가 뒤바뀌어도 곱은 같다. 이름표나 '주' 같은 단위가 없으면 머리글 위치와 크기를 함께 보고,
        // 그래도 분명하지 않으면 맞다고 하지 않는다.
        const qCol = q.cols?.includes('qty'), pCol = p.cols?.includes('price'), told = r.qty || r.price;
        const odd = told ? 0 : (qCol ? 0 : 5) + (pCol ? 0 : 5) + (qv > pv ? 12 : 0);
        const doubt = told || (qv < pv && ((qCol && pCol) || pv / qv >= 20)) ? 0 : 1, cost = i + j + k + odd;
        if (!best || cost < best.cost) best = { cost, qv, pv, av, doubt };
      })));
    }
    if (best) {
      Object.assign(t, { qty: best.qv, price: best.pv, total: best.av, sure: !best.doubt });
      if (best.doubt) t.notes.push('수량과 단가가 서로 바뀌지 않았는지 봐 주세요.');
    } else {
      const take = (list, k) => { const e = list.find((x) => !used.has(x)); if (e) used.add(e); return first(e, k); };
      if (r.qty || r.price || r.loose.some((e) => e.cols?.length)) {
        const col = (k) => r.loose.filter((e) => e.cols?.includes(k));
        t.qty = r.qty ? take([r.qty], 'qty') : take(col('qty'), 'qty');
        t.price = r.price ? take([r.price], 'price') : take(col('price'), 'price');
        t.total = r.amount ? take([r.amount], 'amount') : take(col('amount'), 'amount');
      }
      const spare = r.loose.filter((e) => !used.has(e) && !e.cols?.length);
      if (t.qty == null && t.price == null && spare.length === 2) [t.qty, t.price] = [first(spare[0], 'qty'), first(spare[1], 'price')].sort((a, b) => a - b);
      else if (t.price == null && t.qty != null && spare.length === 1) t.price = first(spare[0], 'price');
      if (t.total && t.qty && t.price == null) { const p = t.total / t.qty; if (usd || Number.isInteger(p)) { t.price = Math.round(p * 1e4) / 1e4; t.notes.push('단가는 금액을 수량으로 나눈 값이에요.'); } }
      if (t.total && t.price && t.qty == null) { const q = Math.round(t.total / t.price); if (q > 0 && fits(q, t.price, t.total, usd)) { t.qty = q; t.notes.push('수량은 금액을 단가로 나눈 값이에요.'); } }
      if (t.qty && t.price && !t.notes.length) t.notes.push(t.total ? '수량×단가가 화면의 금액과 달라요.' : '화면에 금액이 없어 숫자를 견줘 보지 못했어요.');
    }
  }
  Object.assign(t, { fixed: !!r.name?.fixed, unknown: !!r.name?.unknown, nameBox: r.name?.box ?? null });
  if (r.dateDoubt) t.notes.push('날짜를 못 읽어 앞 거래의 날짜를 넣었어요. 날짜를 봐 주세요.');
  if (r.date?.guessed) t.notes.push('화면에 연도가 없어 짐작했어요.');
  if (t.date && t.date > today) { t.date = null; }
  t.void = VOID.test(r.text);
  t.skip = SKIP.test(r.text) && !t.type;
  return t;
}
const score = (ts, recs) => ts.reduce((n, t, i) => n + (t.stock ? 1 : 0) + (t.type ? 1 : 0) + (t.qty ? 1 : 0) + (t.price ? 1 : 0) + (t.total ? 0.5 : 0) + (t.sure ? 2 : 0)
  + (t.date && !recs[i].borrowed ? 0.25 : 0) - (!t.stock || !(t.qty || t.amount) ? 1.5 : 0), 0);

/** lines: [{text, words:[{t,x0,x1,y0,y1}]}] → 거래 후보 목록 (화면에 나온 순서) */
export function parseTrades(lines, { names = [], today }) {
  const read = readLines(lines, names, today), usd = read.some((l) => l.ev.some((e) => e.usd)) && !read.some((l) => /\d\s?원/.test(l.text));
  // 날짜가 이름보다 먼저 나오는 화면이면 날짜부터, 아니면 이름부터 한 묶음으로 보는 쪽을 먼저 믿는다.
  const at = (k) => { const i = read.findIndex((l) => l.ev.some((e) => e.k === k)); return i < 0 ? Infinity : i + read[i].ev.findIndex((e) => e.k === k) / 100; };
  const leads = ['date', 'name', 'type'].sort((a, b) => at(a) - at(b));
  let best = null;
  for (const lead of [...leads, null]) {
    const recs = group(read, lead), ts = recs.map((r) => settle(r, usd, today)), s = score(ts, recs);
    if (!best || s > best.s + 1e-9) best = { s, ts };
  }
  // 날짜도 구분도 없는 묶음은 거래가 아니라 화면의 다른 숫자다.
  return best.ts.filter((t) => !t.skip && (t.type || t.date) && [t.stock, t.qty, t.price ?? t.amount ?? t.total].filter(Boolean).length >= 2);
}

/** 이름 부분만 다시 읽은 글자들 가운데 가장 믿을 만한 이름 */
export function betterName(texts, names) {
  texts = texts.map((t) => t.replace(/^\D?1{1,2}668(?=\s)/, 'TIGER')); // 상표를 숫자로 읽는 일이 잦다
  for (const t of texts) { const m = matchName(t, names); if (m) return { stock: m.name, fixed: m.fixed, unknown: false }; }
  // 한 번에는 다 못 읽었어도, 상표·한글·숫자를 읽은 것이 서로 달라도 모두 맞는 이름이 하나뿐이면 그 이름이다.
  const ko = (x) => x.replace(/[^가-힣]/g, ''), all = texts.map(squash), tail = (x) => x.match(/\d{3}$/)?.[0];
  const fit = [...new Set(names)].filter((n) => { const k = squash(n), brand = n.match(/^[A-Z]{3,}(?= )/)?.[0].toLowerCase(), d = tail(k); return brand && d && ko(k).length >= 2 && all.some((t) => t.startsWith(brand)) && all.some((t) => ko(t) === ko(k)) && all.some((t) => tail(t) === d) && all.every((t) => !tail(t) || tail(t) === d); });
  if (fit.length === 1) return { stock: fit[0], fixed: true, unknown: false };
  const clean = texts.map((t) => t.replace(/[^0-9A-Za-z가-힣&.+\-() ]/g, '').trim()).sort((a, b) => b.replace(/[^가-힣]/g, '').length - a.replace(/[^가-힣]/g, '').length)[0];
  return clean && /[가-힣]{2}/.test(clean) ? { stock: clean, fixed: false, unknown: true } : null;
}
