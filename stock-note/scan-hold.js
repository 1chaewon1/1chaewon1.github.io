// 잔고 화면(지금 가진 주식)을 읽는다. 순수 함수. (tests/scan.test.mjs 로 검증)
// 잔고에는 서로 맞물리는 숫자가 많다. 이름표를 잘못 읽어도, 아래 식이 맞는 짝을 찾아 무엇이 무엇인지 알아낸다.
//   평가금액 − 매입금액 = 평가손익,  수량 × 평균단가 ≈ 매입금액,  수량 × 현재가 ≈ 평가금액,  평가손익 ÷ 매입금액 = 수익률
import { isKnownUs } from './calc.js';
import { cellsOf, matchName, dropNoise, readings } from './scan-parse.js';

const LABEL = /평가손익|평가금액|평가금|매입금액|매입금|투자원금|원금|보유수량|보유주식|보유|잔고수량|주문가능|매도가능|평균단가|평균가|평단가|매입단가|매입가|매입평균가|현재가|수익률|손익률|총손익|손익|비중|매매비용/;
const KINDS = [['cost', /매입금|투자원금|원금/], ['ev', /평가금/], ['pl', /손익(?!률)/], ['rate', /수익률|손익률/], ['avg', /평균|평단|매입단가|매입가/], ['now', /현재가/], ['qty', /보유|잔고수량/], ['free', /가능/]];
const kindOf = (s) => KINDS.find(([, re]) => re.test(s))?.[0];
const labels = (text) => new Set(text.replace(/\s/g, '').match(new RegExp(LABEL.source, 'g')) || []);
/** 거래내역이 아니라 잔고 화면인지 */
export const looksHeld = (lines) => labels(lines.map((l) => cellsOf(l).map((c) => c.text).join(' ')).join(' ')).size >= 3;

const NUM = /([-−–+▲▼△▽]?)\s?([$＄]?)\s?(\d{1,3}(?: \d{3})+(?![\d.,])|\d[\d.,]*)\s?(%|주(?!식|당|문)|원|달러|USD)?/g;
function rowsOf(lines, names) {
  const all = lines.map((l) => cellsOf(l)).filter((c) => c.length);
  const text = (cells) => cells.map((c) => c.text).join('  ');
  let start = 0; const head = [];
  all.forEach((cells, i) => { if (!/\d/.test(text(cells)) && labels(text(cells)).size >= 2) { if (i - start > 1) head.length = 0; head.push(cells.map((c) => ({ k: kindOf(c.text.replace(/\s/g, '')), x0: c.x0, x1: c.x1 })).filter((h) => h.k)); start = i + 1; } });
  const rows = []; let cur = null, label = null;
  const highs = all.flat().map((c) => c.y1 - c.y0).sort((a, b) => a - b), high = highs[highs.length >> 1] || 1;
  const left = (c) => cur && Math.abs(c.x0 - cur.box.x0) < high * 0.5;
  // 이름이 길면 다음 줄로 접힌다. 이름 바로 아래에 왼쪽을 맞춰 나오는 글자는 이름의 나머지로 본다.
  const under = (c) => left(c) && c.y0 - cur.area.y1 < high * 1.15 && c.y1 > cur.area.y1;
  const extend = (c) => { cur.area = { x0: Math.min(cur.area.x0, c.x0), x1: Math.max(cur.area.x1, c.x1), y0: cur.area.y0, y1: c.y1 }; cur.wrapped = true; };
  for (const cells of all.slice(start)) {
    const y0 = Math.min(...cells.map((c) => c.y0)), y1 = Math.max(...cells.map((c) => c.y1)); let named = false; const nums = [];
    // 이름과 금액이 가까워 한 칸으로 붙었으면 나눈다.
    for (const c of cells.flatMap((c) => {
      const i = c.ws.findIndex((w, k) => k && /^[-−–+]?\d{1,3}([.,]\d{3})+/.test(w.t)); if (i < 0 || c.ws[0].y1 - c.ws[0].y0 <= high * 1.8 && !/[A-Za-z]{2}|[가-힣]/.test(c.ws.slice(0, i).map((w) => w.t).join(''))) return [c];
      const part = (ws) => ({ text: ws.map((w, k) => (w.glue || !k ? '' : ' ') + w.t).join(''), ws, x0: ws[0].x0, x1: ws.at(-1).x1, y0: Math.min(...ws.map((w) => w.y0)), y1: Math.max(...ws.map((w) => w.y1)) });
      return [part(c.ws.slice(0, i)), part(c.ws.slice(i))];
    })) {
      const flat = c.text.replace(/\s/g, ''), lab = flat.match(LABEL);
      if (lab) label = kindOf(flat);
      else if (cur && !named && under(c) && !/\d\s?주/.test(c.text) && !matchName(c.text, names) && (/[A-Za-z가-힣]/.test(c.text) || c.y1 - c.y0 > high * 1.8 || (cur.name.unknown && /^\d{2,3}$/.test(c.text)))) { extend(c); continue; }
      else if (!named) { // 줄에서 처음 나오는, 숫자도 이름표도 아닌 글자 칸이 종목명이다
        const m = matchName(c.text, names), raw = m ? c.text : dropNoise(c.text.replace(/\s\d[\d.,]*\s?주(\s.*)?$/, ' ').replace(/[^0-9A-Za-z가-힣&.+\-()|\\ ]/g, ' ')).trim();
        if (m || ((raw.match(/[가-힣]/g) || []).length >= 2 || (raw.match(/[A-Za-z가-힣]/g) || []).length >= 3) && !/^[\d.,\s]*(주|원|달러|%)?$/.test(raw)) {
          cur = { name: m || { name: raw, unknown: true }, box: c, area: { x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 }, wrapped: false, high, y0, y1, nums: [], lines: 0 }; rows.push(cur); named = true;
          if (m) continue;
          const tail = c.text.match(/\s(\d[\d.,]*)\s?주/); if (tail) nums.push({ raw: tail[1], unit: '주', sign: '', c }); continue;
        }
      }
      for (const m of c.text.matchAll(NUM)) { nums.push({ sign: /[-−–▼▽]/.test(m[1]) ? '-' : /[+▲△]/.test(m[1]) ? '+' : '', usd: !!m[2] || /달러|USD/.test(m[4] || ''), raw: m[3], unit: m[4] || '', label: lab ? label : label && nums.length === 0 && cells.length <= 2 ? label : null, c }); label = null; }
    }
    if (!cur || !(nums.length || named)) continue;
    const h = head[cur.lines]; // 머리글의 몇째 줄과 이 거래의 몇째 줄이 짝이다
    if (h) for (const n of nums) { const far = (x) => Math.abs(x.x0 + x.x1 - n.c.x0 - n.c.x1) / 2, best = [...h].sort((a, b) => far(a) - far(b))[0]; if (best && !n.label && far(best) < (n.c.y1 - n.c.y0) * 4) n.label = best.k; }
    cur.nums.push(...nums); cur.lines++; cur.y1 = Math.max(cur.y1, y1);
  }
  return rows;
}

const near = (a, b, part, flat = 0) => Math.abs(a - b) <= Math.max(Math.abs(b) * part, flat);
function solve(row, usd) {
  // 이름이 접히면 줄 수가 달라져 머리글과 짝이 어긋날 수 있다.
  const told = (a, b) => !row.wrapped && a.label === 'cost' && b.label === 'ev';
  const isRate = (n) => n.unit === '%' || (!n.unit && !usd && /^\d{1,4}\.\d{1,2}$/.test(n.raw)) || n.label === 'rate';
  const ns = row.nums.map((n) => ({ ...n, v: isRate(n) ? null : readings(n.raw, n.unit === '주' ? 'qty' : 'price', usd)[0], r: isRate(n) || (usd && /\.\d{1,2}$/.test(n.raw)) ? Number(n.raw.replace(/,/g, '')) : null }));
  const money = ns.filter((n) => n.v > 0 && n.unit !== '주'), rates = ns.filter((n) => n.r != null), counts = ns.filter((n) => n.v > 0 && !n.usd && !['원', '달러'].includes(n.unit) && (n.unit === '주' || n.label === 'qty' || n.v < 1e6));
  const tag = (n, k) => (n?.label === k ? 0.4 : n?.label && n.label !== k ? -0.2 : 0), one = usd ? 0.02 : 1.01;
  const rateFits = (cost, ev) => rates.some((n) => near(Math.abs(ev / cost - 1) * 100, n.r, 0, 0.06) && !(n.sign === '-' && ev > cost) && !(n.sign === '+' && ev < cost));
  const totals = [{ cost: null, ev: null, s: 0, ok: 0 }]; // 매입금액·평가금액 짝
  for (const a of money) for (const b of money) {
    if (a === b) continue;
    const pl = money.find((n) => n !== a && n !== b && near(Math.abs(b.v - a.v), n.v, 0, one) && !(n.sign === '-' && b.v > a.v) && !(n.sign === '+' && b.v < a.v)), r = rateFits(a.v, b.v);
    // 산 금액과 지금 금액이 뒤바뀌어도 차이는 같다. 수익률, 부호, 머리글 가운데 하나가 방향을 알려 줘야 믿는다.
    const way = r && !rateFits(b.v, a.v);
    if (pl) totals.push({ cost: a.v, ev: b.v, way: way || !!pl.sign || told(a, b), s: 1 + (r ? 1 : 0) + (way ? 3 : 0) + (pl.sign ? 3 : b.v > a.v ? 0.3 : 0) + tag(a, 'cost') + tag(b, 'ev'), ok: 1 + (r ? 1 : 0), used: [a, b, pl] });
    // 평가금액과 손익만 나오는 화면: 매입금액은 빼서 구한다
    if (b.sign || b.label === 'pl') for (const dir of b.sign === '-' ? [-1] : b.sign === '+' ? [1] : [1, -1]) { const cost = a.v - dir * b.v; if (cost > 0 && rateFits(cost, a.v)) totals.push({ cost, ev: a.v, way: true, s: 1.2 + tag(a, 'ev'), ok: 1, used: [a, b] }); }
  }
  for (const a of money) if (a.label === 'cost') totals.push({ cost: a.v, ev: null, s: 0.4, ok: 0, used: [a] });
  let best = null;
  for (const t of totals) for (const q of counts) {
    if (t.used?.includes(q)) continue;
    const rest = money.filter((n) => n !== q && !t.used?.includes(n));
    for (const avg of [null, ...rest]) for (const now of [null, ...rest]) {
      if (avg && avg === now) continue;
      let s = t.s + tag(q, 'qty') + (q.unit === '주' ? 0.6 : 0) + (Number.isInteger(q.v) ? 0.1 : 0), ok = t.ok;
      if (avg) { if (t.cost ? near(q.v * avg.v, t.cost, 0.012, one) : avg.label === 'avg') { s += (t.cost ? 1 : 0.2) + tag(avg, 'avg'); ok += t.cost ? 1 : 0; } else continue; }
      if (now) { if (t.ev ? near(q.v * now.v, t.ev, 0.012, one) : now.label === 'now' || (avg && rateFits(avg.v, now.v))) { s += (t.ev ? 1 : 0.2) + tag(now, 'now'); ok += t.ev ? 1 : 0; } else continue; }
      if (!t.cost && !avg) continue;
      if (!avg && !now && q.unit !== '주' && q.label !== 'qty') continue;
      if (!best || s > best.s + 1e-9) best = { s, ok, q: q.v, cost: t.cost, ev: t.ev, avg: avg?.v ?? null, now: now?.v ?? null, way: !!t.way || !t.ev, linked: !!((avg && t.cost) || (now && t.ev)) };
    }
  }
  return best;
}

/** 다시 읽을 이름 칸. 이름부터 수량 줄 위까지, 금액 칸 왼쪽까지를 통째로 잡는다. */
function nameArea(row, q) {
  const { box, area, high } = row, own = { box: area, block: row.wrapped };
  if (!row.wrapped && !row.name.unknown) return own;
  const right = Math.min(...row.nums.filter((n) => /[.,]\d/.test(n.raw) && n.c.x0 > box.x0 + high).map((n) => n.c.x0)) - 6;
  const below = Math.min(...row.nums.filter((n) => Number(n.raw.replace(/,/g, '')) === q && n.c.x1 < right && n.c.y0 > box.y0 + high * 0.8).map((n) => n.c.y0)) - 4;
  if (!Number.isFinite(right) || !Number.isFinite(below) || below - box.y0 < high * 2.1) return own;
  return { box: { x0: box.x0, x1: right, y0: box.y0, y1: below }, block: true };
}

/** → 보유 종목 목록. 저장할 때는 「그만큼 산 것」으로 적는다. */
export function parseHoldings(lines, { names = [], today }) {
  const out = [];
  for (const row of rowsOf(lines, names)) {
    const usd = row.nums.some((n) => n.usd) || (!row.nums.some((n) => n.unit === '원') && !row.name.unknown && isKnownUs(row.name.name)), a = solve(row, usd);
    if (!a || !(a.q > 0)) continue;
    const price = a.cost ? Math.round(a.cost / a.q * 1e6) / 1e6 : a.avg, notes = [];
    // 증권사 평균단가에는 수수료·세금이 들어 있기도 하다. 앱은 매입금액 그대로가 되도록 나눈 값을 쓴다.
    const show = (v) => v.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
    if (a.cost && a.avg && Math.abs(price - a.avg) >= (usd ? 0.01 : 1)) notes.push(`단가는 매입금액÷수량이에요. 화면의 평균단가 ${show(a.avg)}에는 수수료 같은 비용이 들어 있어요.`);
    const sure = a.ok >= 2 && a.linked && a.way; if (!sure) notes.push(a.way ? '숫자를 충분히 견줘 보지 못했어요. 수량과 단가를 봐 주세요.' : '산 금액과 지금 금액이 서로 바뀌지 않았는지 봐 주세요.');
    const at = nameArea(row, a.q);
    out.push({ hold: true, type: 'buy', date: today, stock: row.name.name, unknown: !!row.name.unknown, fixed: !!row.name.fixed, nameBox: at.box, wrapped: at.block, cur: usd ? 'USD' : 'KRW', qty: a.q, price, amount: null, total: a.cost, now: a.now, sure, notes, y0: row.y0, y1: row.y1 });
  }
  return out;
}
