// 「캡처로 적기」 화면: 캡처 고르기 → 읽기 → 사람이 확인 → 저장. 확인 없이 저장하지 않는다.
import * as C from './calc.js';
import * as S from './store.js';
import { parseTrades, betterName } from './scan-parse.js';
import { parseHoldings, looksHeld } from './scan-hold.js';
import { COMMON } from './scan-names.js';
import { readPhoto, closeReader } from './scan-read.js';

const fresh = () => ({ phase: 'pick', items: [], account: null, error: '', note: '', run: 0 });
let st = fresh();
export const scanBusy = () => st.phase === 'check' && st.items.length > 0;

export function scanPage(view, h) {
  const { $, $$, esc } = h;
  st.account ??= S.state.lastAccount || '';
  const redraw = () => { if (location.hash === '#/scan') scanPage(view, h); };
  const reset = (more) => { st.items.forEach((t) => t.pic && URL.revokeObjectURL(t.pic)); const run = st.run + 1, account = st.account; st = { ...fresh(), run, account, ...more }; };

  if (st.phase === 'reading') {
    view.innerHTML = `<div class="set"><p role="status"><b data-step>${esc(st.step)}</b></p><progress max="1" value="${st.progress || 0}"></progress><p class="soft">화면을 켜 둔 채로 기다려 주세요.</p><button class="btn" data-stop>그만두기</button></div>`;
    $('[data-stop]', view).onclick = () => { reset(); closeReader(); redraw(); };
    return;
  }
  if (st.phase === 'pick') {
    view.innerHTML = `<div class="set"><p>증권사 앱의 <b>거래내역</b>이나 <b>잔고</b> 화면을 캡처해서 골라 주세요. 종목·수량·단가가 보여야 해요.</p>
      <label class="btn main wide file">캡처 고르기<input type="file" accept="image/*" multiple></label>
      ${st.error ? `<p class="err" role="alert" style="margin:0">${esc(st.error)}</p>` : ''}
      <p class="small soft">캡처는 이 휴대폰 안에서만 읽고, 밖으로 보내거나 저장하지 않아요. 처음 한 번은 글자 읽기 도구(약 9MB)를 받아서 시간이 조금 걸려요.</p></div>`;
    $('input', view).onchange = (e) => { const f = [...e.target.files]; if (f.length) read(f); };
    return;
  }
  check();

  async function read(files) {
    reset({ phase: 'reading', step: '글자 읽기를 준비하고 있어요…' }); const run = st.run, mine = () => st.run === run; redraw();
    const names = [...h.stockList().map((s) => s.name), ...C.knownNames(), ...COMMON], items = [], bad = [];
    for (const [i, f] of files.entries()) {
      const step = files.length > 1 ? `${files.length}장 중 ${i + 1}장째 읽고 있어요…` : '캡처를 읽고 있어요…';
      try {
        const { lines, crop, reread, done } = await readPhoto(f, (p) => { if (!mine()) return; st.step = step; st.progress = (i + p) / files.length; const b = $('[data-step]', view), g = $('progress', view); if (b && g) { b.textContent = step; g.value = st.progress; } });
        const how = { names, today: C.today() }, list = (looksHeld(lines) && parseHoldings(lines, how)) || parseTrades(lines, how);
        for (const t of list) {
          if ((t.unknown || t.wrapped) && t.nameBox && mine()) Object.assign(t, betterName([...await reread(t.nameBox, t.wrapped).catch(() => []), ...(t.unknown ? [t.stock] : [])], names) ?? { unknown: true });
          if (t.hold) t.notes.push('산 날짜가 화면에 없어 오늘로 적어요. 날짜를 알면 고쳐 주세요.');
          if (t.fixed) t.notes.push('종목명을 비슷한 이름으로 고쳤어요.'); else if (t.unknown) t.notes.push('처음 보는 종목이에요. 이름을 봐 주세요.');
          const pic = await crop(t.y0, t.y1).catch(() => null), show = (v) => (v == null ? '' : h.commas(String(v)));
          items.push({ ...t, type: t.type || '', date: t.date || '', qty: show(t.qty), price: show(t.price), amount: show(t.amount), fx: show(h.lastFx()), photo: i, pic, on: true });
        }
        done();
      } catch (x) {
        if (!mine()) return;
        if (/도구/.test(x.message)) { reset({ error: x.message }); redraw(); return; }
        bad.push(`${i + 1}번째 사진: ${x.message}`);
      }
      if (!mine()) { items.forEach((t) => t.pic && URL.revokeObjectURL(t.pic)); return; }
    }
    closeReader();
    if (!items.length) reset({ error: bad[0] || '거래를 찾지 못했어요. 거래내역이나 잔고가 보이는 화면을 캡처해서 다시 골라 주세요.' });
    else { st.phase = 'check'; st.items = items; st.note = bad.join(' '); }
    if (location.hash === '#/scan') { redraw(); scrollTo(0, 0); } // 읽는 동안 다른 화면을 보고 있으면 건드리지 않는다
  }

  /* ---------- 확인 화면 ---------- */
  function check() {
    const account = () => C.sameAccount(st.account, h.accounts());
    const usd = (t) => t.cur === 'USD', num = C.parseNum;
    function toRecord(t, id) {
      const r = { id, type: t.type, date: t.date, account: account(), stock: C.resolveStock(t.stock), memo: t.hold ? '잔고 캡처로 넣음' : '', photos: [], createdAt: Date.now(), updatedAt: Date.now() };
      if (usd(t)) { r.cur = 'USD'; r.fx = num(t.fx); }
      r.stock = h.stockList().find((s) => s.key === C.keyOf(r))?.name || r.stock;
      if (t.type === 'div') r.amount = num(t.amount); else { r.qty = num(t.qty); r.price = num(t.price); }
      return r;
    }
    function problem(t) {
      if (!t.type) return ['매수인지 매도인지 골라 주세요.', null];
      if (!C.parseDate(t.date) || t.date < '1950') return ['날짜를 골라 주세요.', 'date'];
      if (t.date > C.today()) return ['오늘보다 뒤의 날짜는 적을 수 없어요.', 'date'];
      if (!t.stock.trim()) return ['종목명을 적어 주세요.', 'stock'];
      if (t.type === 'div') { if (!(num(t.amount) > 0)) return ['입금된 금액을 적어 주세요.', 'amount']; } else {
        if (!(num(t.qty) > 0)) return ['수량을 적어 주세요.', 'qty'];
        if (num(t.price) == null) return ['단가를 적어 주세요.', 'price'];
      }
      if (usd(t) && !(num(t.fx) >= 100 && num(t.fx) < 10000)) return ['그날의 환율을 적어 주세요. 예: 1,380', 'fx'];
      return null;
    }
    /** 이미 적은 거래, 앞 사진과 겹친 거래는 기본으로 뺀다. 사람이 직접 켜고 끈 것은 건드리지 않는다. */
    function findTwins() {
      // 사진끼리 겹쳤는지는 처음 읽은 그대로 한 번만 본다. 한쪽을 고쳤다고 다른 쪽이 다시 켜지면 두 번 적힌다.
      if (!st.paired) {
        const before = []; st.paired = true;
        for (const t of st.items) {
          if (!t.stock || !(t.qty || t.amount)) continue;
          const r = toRecord(t, '_'), j = before.findIndex((x) => x.photo !== t.photo && !x.used && C.sameTrade(x.r, r));
          if (j >= 0) { before[j].used = true; t.overlap = true; }
          before.push({ r, photo: t.photo, used: false });
        }
      }
      const left = S.state.records.filter((r) => r.type !== 'note');
      for (const t of st.items) {
        t.twin = '';
        if (problem(t) && !(t.type && t.stock)) { if (!t.touched) t.on = !t.void; continue; }
        const r = toRecord(t, '_'), i = left.findIndex((x) => C.sameTrade(x, r));
        if (i >= 0) { left.splice(i, 1); t.twin = '이미 적은 거래예요.'; } else if (t.hold && h.compute().stocks.get(C.keyOf(r))?.accounts.get(r.account)?.qty > 0) t.twin = `이 계좌에 이미 ${C.qtyText(h.compute().stocks.get(C.keyOf(r)).accounts.get(r.account).qty)}가 적혀 있어요. 넣으면 수량이 더해져요.`; else if (t.overlap) t.twin = '앞 사진과 같은 거래예요.';
        if (!t.touched) t.on = !t.twin && !t.void;
      }
    }
    const input = (t, i, k, label, unit) => `<label class="field">${label}${unit ? ` (${unit})` : ''}<input data-k="${k}" value="${esc(t[k])}" ${k === 'date' ? `type="date" max="${C.today()}"` : k === 'stock' ? 'maxlength="40" autocomplete="off"' : 'data-num inputmode="decimal" maxlength="18" autocomplete="off"'}></label>`;
    const seg = (t, k, label, opts) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, n]) => `<button type="button" data-${k}="${v}" aria-pressed="${t[k] === v}">${n}</button>`).join('')}</div>`;
    const fields = (t, i) => `${seg(t, 'type', '구분', [['buy', '매수'], ['sell', '매도'], ['div', '배당']])}<div class="filters" style="margin:0">${input(t, i, 'date', '날짜')}${input(t, i, 'stock', '종목명')}
      ${t.type === 'div' ? input(t, i, 'amount', '입금액', usd(t) ? '달러' : '원') : input(t, i, 'qty', '수량', '주') + input(t, i, 'price', '단가', usd(t) ? '달러' : '원')}${usd(t) ? input(t, i, 'fx', '그날 환율', '원') : ''}</div>
      ${seg(t, 'cur', '통화', [['KRW', '원 (국내)'], ['USD', '달러 (미국)']])}`;

    findTwins();
    st.items.forEach((t) => { t.open ??= !!problem(t) && t.on; });
    view.innerHTML = `<div class="set"><p><b>${st.items.every((t) => t.hold) ? `가진 종목 ${st.items.length}개를 찾았어요.</b> 지금 가진 만큼 산 것으로 적어요.` : `거래 ${st.items.length}건을 찾았어요.</b>`} 사진과 글자가 같은지 하나씩 봐 주세요. 잘못 읽을 수 있어요.</p>${st.note ? `<p class="flag">${esc(st.note)}</p>` : ''}
        <label class="field">어느 계좌의 거래인가요?<input data-account value="${esc(st.account)}" placeholder="예: 키움" maxlength="40" autocomplete="off"></label><div class="chips" data-accs></div></div>
      ${st.items.map((t, i) => `<section class="set scan" data-i="${i}"><label class="switch"><span>${i + 1}번째 거래 <span class="soft" data-state></span></span><input type="checkbox" role="switch" data-on aria-label="${i + 1}번째 거래 넣기"></label>
        ${t.pic ? `<button type="button" class="peek" data-peek><img src="${t.pic}" alt="캡처에서 이 거래가 있는 부분"><span class="small">눌러서 크게 보기</span></button>` : ''}<div data-sum></div><p class="flag" data-note></p>
        <details ${t.open ? 'open' : ''}><summary>고치기</summary><div class="fix"></div></details><p class="err" role="alert" hidden></p></section>`).join('')}
      <div class="btns" style="margin-top:1.2rem"><button class="btn main" data-save></button><button class="btn" data-again>다른 캡처 고르기</button></div>`;

    const card = (i) => $(`[data-i="${i}"]`, view);
    function paint() { // 글자를 치는 칸은 다시 그리지 않는다
      findTwins();
      $('[data-accs]', view).innerHTML = h.accountHints(st.account).map((a) => `<button type="button" class="chip" data-acc="${esc(a)}">${esc(a)}</button>`).join('') + (h.accounts().length > 4 ? '<button type="button" class="chip" data-findacc>계좌 찾아 고르기</button>' : '');
      st.items.forEach((t, i) => {
        const el = card(i), q = num(t.qty), p = num(t.price), bad = problem(t), name = C.TYPE_NAME[t.type] || '구분 모름';
        el.classList.toggle('off', !t.on); $('[data-on]', el).checked = t.on; $('[data-state]', el).textContent = t.on ? '넣기' : '빼기';
        $('[data-sum]', el).innerHTML = `<p>${t.type ? `<span class="tag ${t.type}">${name}</span>` : ''}<b>${esc(C.resolveStock(t.stock) || '종목 모름')}</b></p>
          <p><b class="num">${t.type === 'div' ? C.cash(num(t.amount) ?? 0, t.cur) : `${q == null ? '수량 모름' : C.qtyText(q)} × ${p == null ? '단가 모름' : usd(t) ? '$' + C.fmt(p, 4) : C.fmt(p, 2) + '원'}`}</b></p>${t.type !== 'div' && q != null && p != null ? `<p class="num">합계 ${C.cash(q * p, t.cur)}</p>` : ''}
          <p class="small soft">${C.parseDate(t.date) ? h.dateText(t.date) : '날짜 모름'}${usd(t) ? ` · 환율 ${esc(t.fx || '모름')}` : ''}</p>${t.sure && !t.edited && !bad ? `<p class="small"><b>✓ ${t.hold ? '수량·매입금액·평가금액이 서로 맞아요.' : '수량×단가가 화면의 금액과 맞아요.'}</b></p>` : ''}${t.now ? `<p class="small soft">현재가 ${usd(t) ? '$' + C.fmt(t.now, 4) : C.won(t.now)}도 함께 적어요.</p>` : ''}`;
        const notes = [t.twin, t.void && '취소되거나 체결되지 않은 거래 같아요.', t.on && bad && bad[0], ...(t.edited ? [] : t.notes), t.on && usd(t) && !t.fxEdited && num(t.fx) > 0 && '환율은 지난번 값이에요. 그날 환율로 고쳐 주세요.'].filter(Boolean);
        $('[data-note]', el).textContent = notes.join(' '); $('[data-note]', el).hidden = !notes.length;
      });
      const n = st.items.filter((t) => t.on).length, b = $('[data-save]', view); b.textContent = n ? `${n}건 노트에 적기` : '넣을 거래를 골라 주세요'; b.disabled = !n;
    }
    function fill(i) {
      const t = st.items[i], el = card(i), box = $('.fix', el); box.innerHTML = fields(t, i);
      $$('[data-num]', box).forEach(h.numberInput);
      $$('[data-k]', box).forEach((x) => { x.oninput = () => { const k = x.dataset.k; t[k] = x.value; if (k === 'fx') t.fxEdited = true; else t.edited = true; $('.err', el).hidden = true; paint(); }; });
      $$('button', box).forEach((b) => { b.onclick = () => {
        if (b.dataset.type) { if (b.dataset.type === 'div' && !t.amount && num(t.qty) && num(t.price)) t.amount = h.commas(String(num(t.qty) * num(t.price))); t.type = b.dataset.type; } else t.cur = b.dataset.cur;
        $('.err', el).hidden = true; fill(i); paint(); $(`[data-${b.dataset.type ? 'type' : 'cur'}="${b.dataset.type || b.dataset.cur}"]`, $('.fix', el)).focus({ preventScroll: true });
      }; });
    }
    st.items.forEach((t, i) => {
      fill(i); const el = card(i), peek = $('[data-peek]', el);
      if (peek) peek.onclick = () => h.showPicture(t.pic, `${i + 1}번째 거래`);
      $('[data-on]', el).onchange = (e) => { t.on = e.target.checked; t.touched = true; $('.err', el).hidden = true; paint(); };
      $('details', el).ontoggle = (e) => { t.open = e.target.open; };
    });
    const acc = $('[data-account]', view); acc.oninput = () => { st.account = acc.value; paint(); };
    $('[data-accs]', view).onclick = async (e) => {
      if (e.target.closest('[data-findacc]')) { const a = await h.chooseAccounts({ one: true }); if (a != null && acc.isConnected) { st.account = acc.value = a; paint(); } return; }
      const b = e.target.closest('[data-acc]'); if (b) { st.account = acc.value = b.dataset.acc; paint(); acc.focus({ preventScroll: true }); } };
    $('[data-again]', view).onclick = async () => { if (await h.ask('다른 캡처를 고를까요?', '지금 읽은 거래는 노트에 적지 않고 지워요.', [[false, '계속 확인하기', 'main'], [true, '지우고 고르기', 'danger']])) { reset(); redraw(); scrollTo(0, 0); } };
    let busy = false;
    $('[data-save]', view).onclick = async () => {
      if (busy) return;
      const i = st.items.findIndex((t) => t.on && problem(t));
      if (i >= 0) {
        const el = card(i), [msg, k] = problem(st.items[i]), e = $('.err', el); $('details', el).open = true; e.textContent = msg; e.hidden = false;
        if (k) $(`[data-k=${k}]`, el).focus({ preventScroll: true }); e.scrollIntoView({ block: 'center' }); return;
      }
      busy = true;
      try {
        // 거래내역은 대개 최근 것부터 나온다. 같은 날 거래의 순서를 지키려고 화면 순서를 거꾸로 센다.
        const on = st.items.filter((t) => t.on), up = on[0].date < on.at(-1).date, now = Date.now();
        const made = on.map((t, n) => ({ ...toRecord(t, S.newId()), createdAt: now + (up ? n : on.length - n) })), records = [...S.state.records, ...made];
        if (!(await h.okWithShortage(records))) return;
        const prices = { ...S.state.prices }; on.forEach((t, n) => { if (t.now) prices[C.keyOf(made[n])] = { price: t.now, date: C.today() }; });
        const undo = h.change(records, { lastAccount: account(), prices });
        reset(); location.hash = '#/log'; h.toast(`${made.length}건을 노트에 적었어요.`, undo);
      } catch (x) { h.tell('저장하지 못했어요', x.message); } finally { busy = false; }
    };
    paint();
  }
}
