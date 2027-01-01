import * as C from './calc.js';
import * as S from './store.js';
import { findHelp } from './help.js';
import { scanPage } from './scan.js';

const { won, signedWon, cash, signedCash, keyOf, isUsd, qtyText, pct, hangulWon, shortWon, today } = C;
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const view = $('#view'), sheet = $('#sheet'), viewer = $('#viewer');
const len = (html) => html.replace(/<[^>]*>/g, '').length;
const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const money = (n) => `<span class="num ${tone(Math.round(n))}">${signedWon(n)}</span>`;
const moneyOf = (n, cur) => `<span class="num ${tone(cur === 'USD' ? Math.round(n * 100) : Math.round(n))}">${signedCash(n, cur)}</span>`;
const dateText = (d) => { const [y, m, day] = d.split('-').map(Number); return `${y}년 ${m}월 ${day}일`; };
const weekday = (d) => '일월화수목금토'[new Date(d + 'T00:00').getDay()];
const byDate = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt);
const trades = () => S.state.records.filter((r) => r.type !== 'note');
const compute = (records = S.state.records) => C.compute(records, S.state.settings, S.state.prices, S.state.usdRate?.rate);
const uniq = (a) => [...new Set(a)];
const accounts = () => uniq([...trades()].sort(byDate).map((r) => r.account));
const stockList = () => [...new Map([...trades()].sort(byDate).map((r) => [keyOf(r), { key: keyOf(r), name: r.stock, cur: isUsd(r) ? 'USD' : 'KRW' }])).values()];
/** 달러 거래를 적을 때 미리 채워 둘 환율: 가장 최근에 적은 값 */
function lastFx() {
  const r = trades().filter(isUsd).sort(byDate)[0], u = S.state.usdRate;
  return u && (!r || (u.date || '') >= r.date) ? u.rate : r?.fx ?? null;
}

/* ---------- 알림과 확인창 ---------- */
let toastTimer;
function toast(msg, undo, label = '되돌리기') {
  const el = $('#toast');
  clearTimeout(toastTimer); el.textContent = msg;
  if (undo) {
    const b = document.createElement('button'); b.textContent = label; el.append(b);
    b.onclick = () => { try { undo(); } catch (x) { tell('되돌리지 못했어요', x.message); } };
  }
  toastTimer = setTimeout(() => { el.textContent = ''; }, undo ? 8000 : 4000);
}
/** 기록을 바꾸고, 바로 되돌릴 수 있는 함수를 돌려준다. 그사이 다른 변경이 있었으면 되돌리지 않는다. */
function change(records, more = {}) {
  const before = S.state.records, prices = S.state.prices;
  S.commit({ records, ...more });
  const after = S.state.records;
  return () => {
    if (S.state.records !== after) { toast('그 뒤에 바뀐 기록이 있어 되돌릴 수 없어요.'); return; }
    S.commit({ records: before, ...(more.prices ? { prices } : {}) }); render(); toast('되돌렸어요.');
  };
}
/** 저장 직후, 무엇이 어떻게 됐는지 한 문장으로 알려 준다. */
function doneText(r) {
  const res = compute(), mine = res.stocks.get(keyOf(r))?.accounts.get(r.account); // 평균은 그 계좌 것만
  if (r.type === 'div') return `${r.stock} 배당 ${cash(r.amount, r.cur)} 적었어요`;
  if (r.type === 'buy') return `${r.stock} ${qtyText(r.qty)} 매수, 이제 평균 ${cash(mine?.qty > 0 ? mine.cost / mine.qty : r.price, r.cur)}`;
  const p = res.results.get(r.id)?.profit;
  return `${r.stock} ${qtyText(r.qty)} 매도${p == null ? '를 적었어요' : p > 0 ? `, ${cash(p, r.cur)} 벌었어요` : p < 0 ? `, ${cash(-p, r.cur)} 손실이에요` : ', 손익은 0원이에요'}`;
}
function ask(title, body, buttons) {
  const el = $('#ask');
  el.innerHTML = `<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="btns">${buttons.map(([, label, cls], i) =>
    `<button class="btn ${cls || ''}" data-i="${i}">${esc(label)}</button>`).join('')}</div>`;
  el.showModal();
  return new Promise((ok) => {
    let answer = null;
    $$('button', el).forEach((b) => { b.onclick = () => { answer = buttons[b.dataset.i][0]; el.close(); }; });
    el.onclose = () => ok(answer);
  });
}
const tell = (title, body) => ask(title, body, [[true, '확인', 'main']]);

/* ---------- 사진 표시 ---------- */
const urls = new Map();
async function hydrate(root) {
  for (const img of $$('img[data-photo]:not([src])', root)) {
    const id = img.dataset.photo;
    try {
      if (!urls.has(id)) { const b = await S.getPhoto(id); if (b) urls.set(id, URL.createObjectURL(b)); }
    } catch { /* 저장소를 못 쓰는 브라우저 */ }
    if (urls.has(id)) img.src = urls.get(id); else img.alt = '사진을 찾을 수 없어요';
  }
}
function openViewer(recId, photoId) {
  const r = S.state.records.find((x) => x.id === recId);
  if (!r) return;
  const what = r.type === 'note' ? '노트' : `${r.stock} ${C.TYPE_NAME[r.type]}`;
  viewer.innerHTML = `<p><b>${dateText(r.date)} · ${esc(what)}</b>${r.memo ? `<br>${esc(r.memo)}` : ''}</p>
    <div class="frame"><img data-photo="${esc(photoId)}" alt="${esc(what)} 사진"></div>
    <div class="btns"><button class="btn" data-z>크게 보기</button><button class="btn" data-e>고치기·지우기</button><button class="btn main" data-c>닫기</button></div>`;
  const img = $('img', viewer), z = $('[data-z]', viewer);
  img.onclick = z.onclick = () => { z.textContent = img.classList.toggle('zoom') ? '화면에 맞추기' : '크게 보기'; };
  $('[data-c]', viewer).onclick = () => viewer.close();
  $('[data-e]', viewer).onclick = () => { viewer.close(); openSheet(r); };
  viewer.showModal(); hydrate(viewer);
}

/** 기록에 붙지 않은 그림 한 장을 크게 본다. */
function showPicture(src, title) {
  viewer.innerHTML = `<p><b>${esc(title)}</b></p><div class="frame"><img class="zoom strip" src="${src}" alt="${esc(title)} 사진"></div><div class="btns"><button class="btn" data-z>화면에 맞추기</button><button class="btn main" data-c>닫기</button></div>`;
  const img = $('img', viewer), z = $('[data-z]', viewer);
  img.onclick = z.onclick = () => { z.textContent = img.classList.toggle('zoom') ? '화면에 맞추기' : '크게 보기'; };
  $('[data-c]', viewer).onclick = () => viewer.close();
  viewer.showModal();
}

/* ---------- 숫자 입력: 쉼표를 자동으로 찍고 커서 자리를 지킨다 ---------- */
function commas(s) {
  let v = s.replace(/[^\d.]/g, '');
  const dot = v.indexOf('.');
  if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 6);
  const [i, f] = v.split('.');
  return i.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',') + (f == null ? '' : '.' + f);
}
function numberInput(el) {
  el.addEventListener('input', (e) => {
    // 쉼표만 지워졌으면 쉼표가 다시 찍혀 제자리걸음이 된다. 지우려던 쪽의 숫자를 하나 지운다.
    if (/^delete/.test(e.inputType || '') && commas(el.value).length === el.value.length + 1) {
      const at = el.selectionStart - (e.inputType === 'deleteContentForward' ? 0 : 1);
      if (at >= 0) { el.value = el.value.slice(0, at) + el.value.slice(at + 1); el.setSelectionRange(at, at); }
    }
    const after = el.value.slice(el.selectionStart).replace(/[^\d.]/g, '').length;
    el.value = commas(el.value);
    let p = el.value.length, left = after;
    while (p > 0 && left > 0) if (el.value[--p] !== ',') left--;
    el.setSelectionRange(p, p);
  });
}

/* ---------- 기록 입력 폼 (새로 적기·고치기 공용) ---------- */
const blankDraft = (type) => ({ type, date: today(), dateAuto: true, cur: 'KRW', fx: '', account: pickedAccs.length === 1 ? pickedAccs[0] : S.state.lastAccount || '', stock: '', qty: '', price: '', amount: '', fee: '', tax: '', memo: '', photos: [] });
function draftOf(r) {
  const d = { ...blankDraft(r.type), ...r, dateAuto: false, photos: r.photos.map((id) => ({ id })) };
  for (const k of ['qty', 'price', 'amount', 'fee', 'tax', 'fx']) d[k] = r[k] == null ? '' : commas(String(r[k]));
  return d;
}
let formNo = 0;
/** 치는 중이면 맞는 계좌를, 이미 있는 계좌가 적혀 있거나 비어 있으면 최근에 쓴 계좌를 보여 준다. */
function accountHints(typed) {
  const t = typed.trim(), list = accounts().filter((a) => a !== t), hit = t && !accounts().includes(t) ? list.filter((a) => C.finds(a, t)) : [];
  return hit.length ? hit.slice(0, 8) : list.slice(0, 4);
}
/** 사람이 적은 내용만 모은 글. 처음과 달라졌는지 견줄 때 쓴다. */
const typedText = (d) => JSON.stringify([d.date, d.account, d.stock, d.cur, d.qty, d.price, d.amount, d.fee, d.tax, d.memo, d.fxTouched ? d.fx : '', d.photos.map((p) => p.id), !!d.loading]);

// 매매일지에 적던 내용은 앱이 닫혔다 열려도 남도록 따로 적어 둔다. 사진은 빼고 몇 장이었는지만 남긴다.
const DRAFT = 'stock-note-draft';
function keepDraft(d) {
  try {
    if (!['stock', 'qty', 'price', 'memo', 'fee', 'tax'].some((k) => d[k].trim()) && !d.photos.length) { localStorage.removeItem(DRAFT); return; }
    const o = { pics: d.photos.length };
    for (const k of ['type', 'date', 'dateAuto', 'cur', 'curSet', 'fx', 'fxTouched', 'fxAuto', 'account', 'stock', 'qty', 'price', 'fee', 'tax', 'memo']) o[k] = d[k];
    localStorage.setItem(DRAFT, JSON.stringify(o));
  } catch { /* 남겨 두지 못해도 적는 데는 지장이 없다 */ }
}
function keptDraft() {
  try {
    const o = JSON.parse(localStorage.getItem(DRAFT)), d = blankDraft(o.type === 'sell' ? 'sell' : 'buy');
    for (const k of Object.keys(d)) if (k !== 'type' && typeof o[k] === typeof d[k]) d[k] = o[k];
    for (const k of ['curSet', 'fxTouched', 'fxAuto']) d[k] = o[k] === true;
    if (d.cur !== 'USD') d.cur = 'KRW';
    toast(`적던 내용을 다시 가져왔어요.${o.pics ? ' 사진은 다시 붙여 주세요.' : ''}`);
    return d;
  } catch { return null; }
}
function dropDraft() { logDraft = null; try { localStorage.removeItem(DRAFT); } catch { /* 저장이 막힌 브라우저 */ } }

function recordForm(root, d, done) {
  const n = 'f' + ++formNo, trade = d.type === 'buy' || d.type === 'sell', fees = trade && S.state.settings.feeOn;
  const old = d.id ? S.state.records.find((r) => r.id === d.id) : null;
  const line = (k, label, ph, num) => `<div class="line"><label for="${n}${k}">${label}</label>${num ? '<span class="unit">' : ''}<input id="${n}${k}" data-k="${k}" ${num ? 'inputmode="decimal" data-num' : ''} placeholder="${ph}" value="${esc(d[k])}" autocomplete="off" maxlength="${k === 'memo' ? 200 : num ? 18 : 40}">${num ? `<span data-unit${num === '$' ? '' : `="${num}"`}>${num === '$' ? '' : num}</span></span>` : ''}</div>`;
  const when = `<div class="line"><label for="${n}date">${d.type === 'div' ? '입금일' : '날짜'}</label><input id="${n}date" type="date" data-k="date" max="${today()}" value="${esc(d.date)}"></div>
    <div class="under chips"><button type="button" class="chip" data-day="0">오늘</button><button type="button" class="chip" data-day="-1">어제</button></div>`;
  root.innerHTML = `<form class="page" novalidate>
    ${trade ? `<div class="seg" role="group" aria-label="구분"><button type="button" data-type="buy" aria-pressed="${d.type === 'buy'}">매수 <span>(샀음)</span></button><button type="button" data-type="sell" aria-pressed="${d.type === 'sell'}">매도 <span>(팔았음)</span></button></div>` : ''}
    ${d.type === 'note' ? when : `<details class="when" ${d.id || d.date !== today() || d.type === 'div' || d.open ? 'open' : ''}><summary><span data-when></span></summary>${when}${line('account', '계좌명', '예: 키움')}<div class="under chips" data-acc></div>${accounts().length > 4 ? '<div class="under"><button type="button" class="chip" data-findacc>계좌 찾아 고르기</button></div>' : ''}</details>
      ${line('stock', '종목명', '이름 또는 코드')}<div class="under" data-stk></div>
      <div class="seg cur" role="group" aria-label="통화"><button type="button" data-cur="KRW">원 (국내)</button><button type="button" data-cur="USD">달러 (미국)</button></div>`}
    ${trade ? line('qty', '수량', '0', '주') + '<div class="under" data-hold></div>' + line('price', '단가', '0', '$') : ''}
    ${d.type === 'div' ? line('amount', '입금액', '들어온 금액', '$') : ''}
    ${d.type === 'note' ? '' : `<div data-fx>${line('fx', '환율', '1달러에 몇 원', '원')}<div class="under small soft" data-fxnote></div></div>`}
    ${fees ? line('fee', '수수료', '', '$') + (d.type === 'sell' ? line('tax', '세금', '', '$') : '') : ''}
    ${line('memo', '메모', d.type === 'note' ? '제목' : '한 줄 메모')}
    <div class="pics"></div>
    <label class="btn wide file">${d.type === 'note' ? '사진 찍기·고르기' : '노트 사진 붙이기'}<input type="file" accept="image/*" multiple></label>
    ${d.type === 'note' ? '<div style="height:14px"></div>' : '<div class="sum"><span>합계</span><output></output><span class="small soft" data-read></span></div>'}
    <div class="err" role="alert" hidden></div>
    <button class="btn main wide">${d.id ? '고친 내용 저장' : d.type === 'note' ? '보관함에 넣기' : '노트에 적기'}</button>
  </form>`;
  const form = $('form', root), inp = (k) => $(`[data-k=${k}]`, form);
  const num = (k) => C.parseNum(d[k]);
  const others = () => S.state.records.filter((r) => r.id !== d.id);

  function held() {
    const key = C.stockKey(C.resolveStock(d.stock), d.cur);
    const until = others().filter((r) => r.date <= d.date);
    return compute(until).stocks.get(key)?.accounts.get(C.sameAccount(d.account, accounts())) || null;
  }
  const us = () => d.cur === 'USD';
  /** 이미 적은 종목이거나 잘 알려진 미국 종목이면 통화를 대신 골라 준다. 다시 그리지 않아 한글 입력이 끊기지 않는다. */
  function guessCur() {
    if (d.curSet || d.id) return;
    const name = C.stockKey(C.resolveStock(d.stock)), known = stockList().find((s) => C.stockKey(s.name) === name);
    // 'KO'를 지나 'KODEX'가 되듯 입력 도중의 짐작은 틀릴 수 있어, 글자가 바뀔 때마다 원화부터 다시 고른다.
    d.cur = known ? known.cur : C.isKnownUs(d.stock) ? 'USD' : 'KRW';
  }
  function hints() {
    if (d.type !== 'note') {
      if (us() && !d.fx && !d.fxTouched) { const f = lastFx(); if (f) { d.fx = commas(String(f)); d.fxAuto = true; inp('fx').value = d.fx; } }
      $('[data-fx]', form).hidden = !us();
      $('[data-fxnote]', form).textContent = d.fxAuto ? '지난번 환율' : '';
      $$('[data-cur]', form).forEach((b) => b.setAttribute('aria-pressed', b.dataset.cur === d.cur));
      $$('[data-unit=""]', form).forEach((u) => { u.textContent = us() ? '달러' : '원'; });
      $('[data-when]', form).textContent = `${d.date === today() ? '오늘' : C.parseDate(d.date) ? dateText(d.date) : '날짜 없음'} · ${d.account.trim() || '기본 계좌'}`;
      const acc = accountHints(d.account);
      $('[data-acc]', form).innerHTML = acc.map((a) => `<button type="button" class="chip" data-set="account" data-v="${esc(a)}">${esc(a)}</button>`).join('');
      const typed = C.stockKey(d.stock), real = C.resolveStock(d.stock);
      const names = stockList().filter((s) => C.stockKey(s.name) !== typed && C.stockKey(s.name).includes(typed)).slice(0, 5);
      $('[data-stk]', form).innerHTML = (real !== d.stock.trim() ? `<p><b>${esc(real)}</b>(으)로 적어요.</p>` : '')
        + (names.length ? `<div class="chips">${names.map((s) => `<button type="button" class="chip" data-set="stock" data-c="${s.cur}" data-v="${esc(s.name)}">${esc(s.name)}</button>`).join('')}</div>` : '');
    }
    const q = num('qty'), p = num('price'), out = $('output', form), read = $('[data-read]', form);
    if (trade) {
      const h = d.type === 'sell' && d.stock.trim() ? held() : null;
      $('[data-hold]', form).innerHTML = d.type === 'sell' && d.stock.trim()
        ? (h?.qty > 0 ? `<p>이 계좌에 <b>${qtyText(h.qty)}</b> 있음 · 평균 ${cash(h.cost / h.qty, d.cur)}</p><div class="chips"><button type="button" class="chip" data-set="qty" data-v="${h.qty}">전부 팔았음</button></div>` : '<p>이 계좌에 기록된 보유 수량이 없어요.</p>') : '';
      const amount = q != null && p != null ? q * p : null;
      if (fees) {
        const auto = C.autoFee({ type: d.type, cur: d.cur, qty: q || 0, price: p || 0 }, S.state.settings);
        inp('fee').placeholder = `자동 ${C.fmt(auto.fee, 2)}`; if (inp('tax')) inp('tax').placeholder = `자동 ${C.fmt(auto.tax, 2)}`;
      }
      out.textContent = amount == null ? '—' : cash(amount, d.cur);
      let extra = inWon(amount);
      if (d.type === 'sell' && amount != null && h?.qty >= q && q > 0) {
        const r = C.compute([...others().filter((x) => x.date <= d.date), build('_')], S.state.settings).results.get('_');
        if (r?.profit != null) extra += `${extra ? ' · ' : ''}이번 손익 ${signedCash(r.profit, d.cur)}${us() && num('fx') > 0 ? ` (원화 ${signedWon(r.profitK)})` : ''}`;
      }
      read.textContent = extra;
    } else if (d.type === 'div') {
      const a = num('amount'); out.textContent = a == null ? '—' : cash(a, d.cur); read.textContent = inWon(a);
    }
    d.keep?.();
  }
  const inWon = (v) => (us() ? (v > 0 && num('fx') > 0 ? `약 ${hangulWon(v * num('fx'))}` : '') : v >= 10000 ? hangulWon(v) : '');
  function pics() {
    $('.pics', form).innerHTML = d.photos.map((p, i) => `<div class="pic"><img alt="붙인 사진 ${i + 1}" ${p.url ? `src="${p.url}"` : `data-photo="${esc(p.id)}"`}><button type="button" data-drop="${i}">빼기</button></div>`).join('') + (d.loading ? '<p class="soft" role="status">사진 넣는 중…</p>' : '');
    hydrate(form); d.keep?.();
  }
  function build(id) {
    const r = { id, type: d.type, date: d.date, memo: d.memo.trim(), photos: d.photos.map((p) => p.id), createdAt: old?.createdAt ?? Date.now(), updatedAt: Date.now() };
    if (d.type === 'note') return r;
    r.account = C.sameAccount(d.account, accounts()); r.stock = C.resolveStock(d.stock);
    // 이미 쓰던 종목이면 처음 적은 표기를 그대로 쓴다 (띄어쓰기·대소문자 차이 방지)
    if (us()) { r.cur = 'USD'; r.fx = num('fx'); }
    if (!old) r.stock = stockList().find((s) => s.key === keyOf(r))?.name || r.stock;
    if (d.type === 'div') r.amount = num('amount');
    else {
      r.qty = num('qty'); r.price = num('price');
      for (const k of d.type === 'sell' ? ['fee', 'tax'] : ['fee']) if (num(k) != null) r[k] = num(k);
    }
    return r;
  }
  function fail(msg, k) {
    const e = $('.err', form); e.textContent = msg; e.hidden = false;
    if (k === 'date') $('details', form)?.setAttribute('open', '');
    // 안내문을 그 칸 바로 아래로 옮기고, 둘 다 화면 가운데에 보이게 한다.
    const el = k && inp(k);
    if (el) { el.closest('.line').after(e); el.focus({ preventScroll: true }); } else $('.btn.main', form).before(e);
    e.scrollIntoView({ block: 'center' });
  }

  $$('[data-num]', form).forEach(numberInput);
  form.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k) return;
    d[k] = e.target.value; if (k === 'stock') guessCur(); if (k === 'fx') { d.fxTouched = true; d.fxAuto = false; } if (k === 'date') d.dateAuto = false;
    $('.err', form).hidden = true; hints();
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button[type=button]'); if (!b) return;
    if (b.dataset.findacc != null) { chooseAccounts({ one: true }).then((a) => { if (a == null || !form.isConnected) return; d.account = a; inp('account').value = a; hints(); }); return; }
    if (b.dataset.cur) { d.cur = b.dataset.cur; d.curSet = true; }
    if (b.dataset.type) { d.type = b.dataset.type; recordForm(root, d, done); $(`[data-type=${d.type}]`, root).focus(); return; }
    if (b.dataset.c) { d.cur = b.dataset.c; d.curSet = false; }
    if (b.dataset.day) { d.dateAuto = b.dataset.day === '0'; d.date = today(+b.dataset.day); inp('date').value = d.date; }
    if (b.dataset.set) { const k = b.dataset.set; d[k] = k === 'qty' ? commas(b.dataset.v) : b.dataset.v; inp(k).value = d[k]; inp(k).focus({ preventScroll: true }); }
    if (b.dataset.drop) { d.photos.splice(+b.dataset.drop, 1); pics(); }
    $('.err', form).hidden = true; hints();
  });
  $('details', form)?.addEventListener('toggle', (e) => { d.open = e.target.open; });
  // 사진을 줄이는 동안 폼을 다시 그릴 수 있으므로, 결과는 늘 지금 보이는 폼(d.ui)에 알린다.
  d.ui = { pics, fail };
  $('input[type=file]', form).onchange = (e) => {
    const files = [...e.target.files], before = d.loading; e.target.value = '';
    if (!files.length) return;
    const job = (async () => {
      let ok = (await before) ?? true;
      for (const f of files) {
        try { const blob = await S.shrink(f); d.photos.push({ id: S.newId(), blob, url: URL.createObjectURL(blob) }); d.ui.pics(); } catch (x) { ok = false; d.ui.fail(x.message); }
      }
      if (d.loading === job) { d.loading = null; d.ui.pics(); }
      return ok;
    })();
    d.loading = job; pics();
  };
  let busy = false;
  form.onsubmit = async (e) => {
    e.preventDefault(); if (busy) return;
    if (d.loading) { // 사진이 다 들어온 뒤에 저장한다
      const b = $('.btn.main', form), text = b.textContent;
      busy = true; b.textContent = '사진 넣는 중…';
      let ok = true; while (d.loading) ok = (await d.loading) && ok;
      busy = false; b.textContent = text;
      if (!ok || !form.isConnected) return;
    }
    if (d.dateAuto) d.date = today(); // '오늘'로 둔 채 자정을 넘긴 경우
    if (!C.parseDate(d.date)) return fail('날짜를 골라 주세요.', 'date');
    if (d.date < '1950') return fail('연도를 확인해 주세요.', 'date');
    if (d.date > today()) return fail('오늘보다 뒤의 날짜는 적을 수 없어요.', 'date');
    if (d.type !== 'note' && !d.stock.trim()) return fail('종목명을 적어 주세요.', 'stock');
    if (trade && !(num('qty') > 0)) return fail('수량을 적어 주세요.', 'qty');
    if (trade && num('price') == null) return fail('단가를 적어 주세요.', 'price');
    if (d.type === 'div' && !(num('amount') > 0)) return fail('입금된 금액을 적어 주세요.', 'amount');
    if (d.type !== 'note' && us() && !(num('fx') >= 100 && num('fx') < 10000)) return fail('환율을 확인해 주세요. 예: 1,380', 'fx');
    if (d.type === 'note' && !d.photos.length) return fail('사진을 먼저 골라 주세요.');
    busy = true;
    try {
      const rec = build(d.id || S.newId()), records = [...others(), rec];
      if (!(await okWithShortage(records))) return;
      const fresh = d.photos.filter((p) => p.blob);
      if (fresh.length) {
        try { await S.putPhotos(fresh); } catch { return fail('사진을 저장하지 못했어요. 사진을 빼고 저장하거나, 비공개 창이 아닌지 확인해 주세요.'); }
      }
      const undo = change(records, rec.account ? { lastAccount: rec.account } : {});
      for (const p of fresh) urls.set(p.id, p.url);
      done(rec, undo);
    } catch (x) { fail(x.message); } finally { busy = false; }
  };
  pics(); hints();
}

/** 이 변경으로 '산 것보다 많이 판' 기록이 새로 생기면 먼저 물어본다. */
async function okWithShortage(records) {
  const before = compute().results;
  const bad = compute(records).sells.find((s) => s.excess > (before.get(s.id)?.excess || 0));
  if (!bad) return true;
  return ask('매수 기록이 모자라요', `${dateText(bad.date)} ${bad.stock} 매도 중 ${qtyText(bad.excess)}는 같은 계좌의 매수 기록이 없어 손익에서 빠져요.`,
    [[false, '돌아가서 확인하기', 'main'], [true, '그대로 저장하기']]);
}

/** draft를 주면 닫혔던 창을 적던 내용 그대로 다시 연다. */
function openSheet(rec, type, draft) {
  const d = draft || (rec ? draftOf(rec) : blankDraft(type.type || type));
  if (!draft && !rec && type.date) { d.date = type.date; d.dateAuto = false; }
  const name = C.TYPE_NAME[d.type], start = d.start ||= typedText(d);
  let finished = false;
  const finish = () => { finished = true; sheet.close(); };
  const tryClose = async () => {
    if (typedText(d) === start || await ask('적던 내용이 있어요', '닫으면 적던 내용이 지워져요.', [[false, '계속 적기', 'main'], [true, '지우고 닫기', 'danger']])) finish();
  };
  sheet.oncancel = (e) => { if (e.target === sheet && typedText(d) !== start) { e.preventDefault(); tryClose(); } };
  // 뒤로 가기처럼 물어볼 틈 없이 닫혔으면 다시 열 수 있게 해 준다.
  sheet.onclose = (e) => {
    if (e.target !== sheet) return;
    sheet.innerHTML = '';
    if (!finished && typedText(d) !== start) toast('적던 창이 닫혔어요.', () => { if (!sheet.open) { toast(''); openSheet(rec, type, d); } }, '이어서 적기');
  };
  sheet.innerHTML = `<div class="head"><h2>${rec ? '기록 고치기' : d.type === 'div' ? '배당 적기' : '노트 사진 넣기'}</h2><button class="btn" data-x>닫기</button></div><div data-form></div>
    ${rec ? '<div class="btns"><button class="btn danger" data-del>이 기록 지우기</button></div>' : ''}`;
  recordForm($('[data-form]', sheet), d, (r, undo) => {
    finish(); render();
    toast(rec ? '고친 내용을 저장했어요.' : r.type === 'note' ? '보관함에 넣었어요.' : doneText(r), undo);
  });
  $('[data-x]', sheet).onclick = tryClose;
  if (rec) $('[data-del]', sheet).onclick = async () => {
    const what = rec.type === 'note' ? '노트 사진' : `${rec.stock} ${name} 기록`;
    if (!(await ask('정말 지울까요?', `${dateText(rec.date)} ${what}을 지워요.${rec.photos.length && rec.type !== 'note' ? ' 붙인 사진도 지워져요.' : ''}`, [[false, '지우지 않기', 'main'], [true, '지우기', 'danger']]))) return;
    const records = S.state.records.filter((r) => r.id !== rec.id);
    if (!(await okWithShortage(records))) return;
    let undo;
    try { undo = change(records); } catch (x) { await tell('지우지 못했어요', x.message); return; }
    finish(); render(); toast('지웠어요.', undo);
  };
  sheet.showModal(); sheet.scrollTop = 0;
}

/* ---------- 공통 조각 ---------- */
function row(r, result, showDate) {
  const res = result.results.get(r.id);
  const right = r.type === 'sell' ? (res?.profit == null ? '손익 모름' : moneyOf(res.profit, r.cur) + (isUsd(r) ? `<span class="small">${money(res.profitK)}</span>` : '')) : `<span class="num">${cash(r.type === 'div' ? r.amount : r.qty * r.price, r.cur)}</span>${isUsd(r) ? `<span class="small soft num">${won((r.type === 'div' ? r.amount : r.qty * r.price) * r.fx)}</span>` : ''}`;
  const sub = [showDate && dateText(r.date), r.type !== 'div' && `${qtyText(r.qty)} × ${isUsd(r) ? '$' + C.fmt(r.price, 4) : C.fmt(r.price, 2) + '원'}`, isUsd(r) && `환율 ${C.fmt(r.fx, 2)}원`, r.account].filter(Boolean).map(esc).join(' · ');
  return `<li><button class="row" data-act="edit" data-id="${esc(r.id)}"><span><span class="tag ${r.type}">${C.TYPE_NAME[r.type]}</span><b>${esc(r.stock)}</b></span><span class="r">${right}</span>
    <span class="memo small">${sub}${res?.rate != null ? ` · 수익률 ${pct(res.rate)}` : ''}${r.photos.length ? ` · 사진 ${r.photos.length}장` : ''}</span>
    ${r.memo ? `<span class="note">“${esc(r.memo)}”</span>` : ''}${res?.excess > 0 ? `<span class="note"><span class="flag">${qtyText(res.excess)}는 매수 기록 없음 · 손익에서 제외</span></span>` : ''}</button></li>`;
}
function backupInfo() {
  const { lastBackup, records } = S.state;
  const fresh = records.filter((r) => !lastBackup || r.updatedAt > lastBackup).length;
  if (!lastBackup) return { text: '아직 백업한 적이 없어요.', warn: records.length > 0, fresh };
  const t = new Date(lastBackup), ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const days = Math.round((new Date(today() + 'T00:00') - new Date(ymd + 'T00:00')) / 864e5);
  return { text: `마지막 백업: ${dateText(ymd)} (${days <= 0 ? '오늘' : days + '일 전'})`, warn: days >= 30 && fresh > 0, fresh };
}

/* ---------- 계좌 고르기 (보는 화면 공용) ---------- */
let pickedAccs = []; // 비어 있으면 전체. 앱을 새로 열면 늘 전체부터 보여 준다.
const pickedTrades = () => trades().filter((r) => !pickedAccs.length || pickedAccs.includes(r.account));
const sortedAccounts = () => accounts().sort((a, b) => a.localeCompare(b, 'ko'));
/** 계좌가 둘 이상일 때만 나온다. 없어진 계좌는 고른 것에서 뺀다. */
function accPicker() {
  const list = accounts(); pickedAccs = pickedAccs.filter((a) => list.includes(a));
  if (list.length < 2) { pickedAccs = []; return ''; }
  return `<div class="accbar"><button class="btn" data-act="accs"><span class="small">보는 계좌</span><b>${esc(C.accountsText(pickedAccs, list))}</b><u>바꾸기</u></button>${pickedAccs.length ? `<button class="chip" data-act="acc-all">전체 계좌 보기</button>` : ''}</div>`;
}
function setPicked(list) {
  pickedAccs = list.length === accounts().length ? [] : list;
  // 한 계좌만 보고 있으면 새로 적는 거래도 그 계좌로 시작한다. 적던 내용이 있으면 건드리지 않는다.
  if (pickedAccs.length === 1 && logDraft && !['stock', 'qty', 'price'].some((k) => logDraft[k].trim())) logDraft.account = pickedAccs[0];
  filter.limit = 40; render(); scrollTo(0, 0);
}
/** 계좌 찾기 창. one이면 하나를 골라 이름을, 아니면 고른 이름 목록을 돌려준다. 그냥 닫으면 null. */
function chooseAccounts({ one = false, chosen = [], title = '계좌 고르기' } = {}) {
  const el = $('#picker'), all = sortedAccounts(), on = new Set(chosen); let q = '', touched = false, answer = null;
  el.innerHTML = `<div class="head"><h2>${esc(title)}</h2><button class="btn" data-x>닫기</button></div>
    <label class="field">이름이나 증권사로 찾기<input type="search" placeholder="예: 박채원, 키움" autocomplete="off"></label>
    <p class="small soft" role="status" data-n></p><div data-list></div><div class="foot" data-foot></div>`;
  const close = (v) => { answer = v; el.close(); };
  const found = () => all.filter((a) => C.finds(a, q));
  function paint() {
    const hit = found(), groups = new Map(); for (const a of hit) { const o = C.ownerOf(a); groups.set(o, [...(groups.get(o) || []), a]); }
    $('[data-n]', el).textContent = q.trim() ? `${hit.length}개 찾음` : `계좌 ${all.length}개`;
    $('[data-list]', el).innerHTML = hit.length ? [...groups].map(([o, list]) => `<div class="accgroup">${list.length > 1 ? `<div class="grouphead"><b>${esc(o)}</b>${one ? '' : `<button type="button" class="chip" data-group="${esc(o)}">${list.every((a) => on.has(a)) ? `${list.length}개 빼기` : `${list.length}개 모두`}</button>`}</div>` : ''}
      ${list.map((a) => (one ? `<button type="button" class="accrow" data-one="${esc(a)}">${esc(a)}</button>` : `<label class="accrow"><input type="checkbox" value="${esc(a)}" ${on.has(a) ? 'checked' : ''}><span>${esc(a)}</span></label>`)).join('')}</div>`).join('') : '<p class="empty">찾는 계좌가 없어요.</p>';
    foot();
  }
  function foot() {
    if (one) return;
    const hit = found(), b = [], typed = q.trim() && hit.length;
    if (typed) b.push(['found', `찾은 ${hit.length}개만 보기`]);
    if (on.size) b[touched || !typed ? 'unshift' : 'push'](['on', `고른 ${on.size}개 보기`]);
    if (!typed) b.push(['all', '전체 계좌 보기']);
    $('[data-foot]', el).innerHTML = b.map(([k, t], i) => `<button type="button" class="btn ${i ? '' : 'main'}" data-go="${k}">${t}</button>`).join('');
  }
  $('input', el).oninput = (e) => { q = e.target.value; paint(); };
  $('[data-list]', el).onchange = (e) => { touched = true; if (e.target.checked) on.add(e.target.value); else on.delete(e.target.value); const y = el.scrollTop; paint(); el.scrollTop = y; $(`input[value="${CSS.escape(e.target.value)}"]`, el)?.focus({ preventScroll: true }); };
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.x != null) close(null);
    else if (b.dataset.one != null) close(b.dataset.one);
    else if (b.dataset.group != null) { const g = found().filter((a) => C.ownerOf(a) === b.dataset.group), full = g.every((a) => on.has(a)); g.forEach((a) => (full ? on.delete(a) : on.add(a))); touched = true; paint(); } else if (b.dataset.go) close(b.dataset.go === 'all' ? [] : b.dataset.go === 'found' ? found() : all.filter((a) => on.has(a)));
  };
  paint(); el.showModal(); el.scrollTop = 0;
  return new Promise((ok) => { el.onclose = (e) => { if (e.target === el) { el.innerHTML = ''; ok(answer); } }; });
}

/* ---------- ① 요약 ---------- */
function home() {
  const picker = accPicker(), recs = pickedTrades(), res = compute(recs), t = res.total, b = backupInfo();
  const recent = [...recs].sort(byDate).slice(0, 3);
  const est = t.priced > 0;
  const card = (label, value, note) => `<div class="card"><dt>${label}</dt><dd><div class="big num" style="--n:${len(value)}">${value}</div>${note ? `<div class="small soft">${note}</div>` : ''}</dd></div>`;
  const withUsd = (v, text) => (recs.some(isUsd) && v ? `달러 ${text} 포함` : '');
  const now = today(), m = +now.slice(5, 7) - 1, month = C.periodStats(recs, res, 'month', now.slice(0, 4)), sum = month.realized[m] + month.dividend[m];
  const hello = !trades().length ? '첫 거래를 적어 볼까요?' : sum > 0 ? `이번 달<br><b class="num up">${won(sum)}</b> 벌었어요` : sum < 0 ? `이번 달<br><b class="num down">${won(-sum)}</b> 손실이에요` : '이번 달 손익은<br>아직 없어요';
  const lost = S.brokenCopy();
  view.innerHTML = `${lost ? `<div class="notice warn" role="alert"><p><b>전에 적은 기록을 읽지 못했어요.</b><br>기록 원본과 사진은 지우지 않고 그대로 두었어요. 백업 파일이 있으면 불러와 주세요.</p>
    <a class="btn main" href="#/box/backup">백업 불러오러 가기</a><button class="btn" data-act="save-broken">읽지 못한 원본 저장</button><button class="btn" data-act="hide-broken">알림 닫기</button></div>` : ''}${picker}<p class="hello">${hello}</p><dl class="cards">
    ${card('총투자금', won(t.cost), withUsd(t.usdCost, C.usd(t.usdCost)))}
    ${card(est ? '추정 평가금' : '기록 기준 잔고', won(t.value), est && t.priced < t.holding ? `보유 ${t.holding}종목 중 ${t.priced}종목만 현재가 반영` : '')}
    ${card('실현손익', money(t.realized), withUsd(t.usdRealized, C.signedUsd(t.usdRealized)))}
    ${card('누적 배당금', won(t.div), withUsd(t.usdDiv, C.usd(t.usdDiv)))}
  </dl>
  <div class="btns"><a class="btn main" href="#/log">+ 매수/매도 적기</a><button class="btn" data-act="new-div">+ 배당 적기</button></div>
  <h2>최근 기록</h2>
  ${recent.length ? `<ul class="list">${recent.map((r) => row(r, res, true)).join('')}</ul>` : '<p class="empty">아직 적은 기록이 없어요.</p>'}
  <h2>백업</h2>
  <div class="notice ${b.warn ? 'warn' : ''}"><p><b>${b.text}</b>${b.fresh ? `<br>백업하지 않은 기록이 ${b.fresh}건 있어요.` : ''}</p>
  <a class="btn" href="#/box/backup">백업하러 가기</a></div>`;
}

/* ---------- ② 매매일지 ---------- */
let logDraft = null;
const filter = { q: '', stock: '', type: '', asc: false, limit: 40 };
function log() {
  logDraft ||= keptDraft() || blankDraft('buy');
  const mine = logDraft;
  mine.keep = () => { if (logDraft === mine) keepDraft(mine); };
  if (logDraft.dateAuto) logDraft.date = today();
  const sel = (k, label, opts) => `<label class="field">${label}<select data-f="${k}"><option value="">전체</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${filter[k] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const picker = accPicker(), held = new Set(pickedTrades().map(keyOf)), stocksHere = stockList().filter((s) => held.has(s.key));
  if (filter.stock && !held.has(filter.stock)) filter.stock = '';
  view.innerHTML = `<a class="btn wide" style="margin-bottom:1rem" href="#/scan">증권사 캡처로 적기</a><div data-form></div><h2>거래 내역</h2>
    ${picker}${trades().length ? `<div class="filters"><label class="field full">찾기<input type="search" data-f="q" value="${esc(filter.q)}" placeholder="종목, 계좌, 메모"></label>
    ${sel('stock', '종목', stocksHere.map((s) => [s.key, s.name]))}${sel('type', '구분', [['buy', '매수'], ['sell', '매도'], ['div', '배당']])}</div>` : ''}
    <div data-list></div>`;
  recordForm($('[data-form]', view), logDraft, (r, undo) => {
    dropDraft();
    logDraft = { ...blankDraft('buy'), date: r.date, dateAuto: r.date === today(), account: r.account };
    render(); scrollTo(0, 0); $('#title').focus({ preventScroll: true });
    toast(doneText(r), undo);
  });
  $$('[data-f]', view).forEach((el) => { el.oninput = () => { filter[el.dataset.f] = el.value; filter.limit = 40; logList(); }; });
  logList();
}
function logList() {
  const res = compute(), q = filter.q.trim();
  const hit = pickedTrades().filter((r) => (!filter.stock || keyOf(r) === filter.stock)
    && (!filter.type || r.type === filter.type) && (!q || [r.stock, r.account, r.memo].some((t) => C.finds(t || '', q)))).sort(byDate);
  if (filter.asc) hit.reverse();
  let day = '', html = '';
  for (const r of hit.slice(0, filter.limit)) {
    if (r.date !== day) { html += `${day ? '</ul>' : ''}<p class="day">${dateText(r.date)} (${weekday(r.date)})</p><ul>`; day = r.date; }
    html += row(r, res);
  }
  $('[data-list]', view).innerHTML = !trades().length ? '<p class="empty">아직 적은 기록이 없어요.</p>'
    : `<div class="chips" style="align-items:center;justify-content:space-between;margin-bottom:.8rem"><b role="status">${hit.length}건</b><button class="chip" data-act="sort">${filter.asc ? '오래된 날짜부터' : '최근 날짜부터'} ⇅</button></div>
      ${hit.length ? `<div class="list">${html}</ul></div>` : '<p class="empty">조건에 맞는 기록이 없어요.</p>'}
      ${hit.length > filter.limit ? '<button class="btn wide" style="margin-top:14px" data-act="more">더 보기</button>' : ''}`;
}

/* ---------- ③ 종목별 성적표 ---------- */
function stockKV(s) {
  const two = (a, b) => (isUsd(s) ? `${a}<span class="small">${b}</span>` : a);
  const kv = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  return `<dl class="kv">${kv('보유수량', s.qty > 0 ? qtyText(s.qty) : s.traded ? '전부 팔았음' : '매수 기록 없음')}${kv('평균단가', s.avg == null ? '—' : cash(s.avg, s.cur))}${kv('누적 매수금액', two(cash(s.bought, s.cur), won(s.boughtK)))}
    ${kv('실현손익', two(moneyOf(s.realized, s.cur), money(s.realizedK)))}${kv('누적 배당', two(cash(s.div, s.cur), won(s.divK)))}${s.weight == null ? '' : kv('투자 비중', C.fmt(s.weight * 100, 1) + '%')}</dl>`;
}
const rateText = (s) => (s.rate == null ? '<span class="small soft">수익률 —</span>' : `<span class="num ${tone(Math.round(s.rate * 1e4))}">${pct(s.rate)}</span>`);
function stocks() {
  const picker = accPicker(), list = [...compute(pickedTrades()).stocks.values()].sort((a, b) => (b.qty > 0) - (a.qty > 0) || b.valueK - a.valueK || (a.lastDate < b.lastDate ? 1 : -1));
  view.innerHTML = picker + (list.length ? `<ul>${list.map((s) => `<li><a class="stock" style="text-decoration:none;color:inherit" href="#/stock/${encodeURIComponent(s.key)}"><h2><span>${esc(s.name)} ›</span>${rateText(s)}</h2>${stockKV(s)}</a></li>`).join('')}</ul>`
    : '<p class="empty">아직 적은 기록이 없어요.</p><div class="btns" style="margin-top:14px"><a class="btn main" href="#/log">+ 매수/매도 적기</a></div>');
}
function stock(key) {
  const picker = accPicker(), res = compute(pickedTrades()), s = res.stocks.get(key);
  if (!s) { location.replace('#/stocks'); return; }
  const mine = pickedTrades().filter((r) => keyOf(r) === key).sort(byDate);
  const acc = [...s.accounts].filter(([, p]) => p.qty > 0);
  const pics = mine.flatMap((r) => r.photos.map((p) => [r.id, p]));
  view.innerHTML = `${picker}<div class="stock"><h2><span>수익률</span>${s.rate == null ? "—" : rateText(s)}</h2>${isUsd(s) && s.rateK != null ? `<p class="small soft">원화 기준 <b class="${tone(s.rateK)}">${pct(s.rateK)}</b></p>` : ''}${stockKV(s)}</div>
    ${s.qty > 0 ? `<h2>현재가</h2><form class="set" data-price><label class="field">지금 한 주 가격 (${isUsd(s) ? '달러' : '원'})<input data-num name="price" inputmode="decimal" value="${s.price == null ? '' : commas(String(s.price))}" placeholder="0"></label>${isUsd(s) ? `<label class="field">지금 환율 (원)<input data-num name="fx" inputmode="decimal" value="${commas(String(S.state.usdRate?.rate ?? lastFx() ?? ''))}"></label>` : ''}
      ${s.price != null ? `<p>${s.priceDate ? dateText(s.priceDate) + '에 적음 · ' : ''}평가금 <b>${cash(s.value, s.cur)}</b> · 평가손익 <b>${moneyOf(s.unrealized ?? 0, s.cur)}</b>${isUsd(s) ? `<br>원화로 <b>${won(s.valueK)}</b> · <b>${money(s.unrealizedK ?? 0)}</b>` : ''}</p>` : ''}
      <button class="btn">현재가 저장</button></form>` : ''}
    ${acc.length > 1 ? `<h2>계좌별 보유</h2><div class="set"><dl class="kv">${acc.map(([a, p]) => `<div><dt>${esc(a)}</dt><dd>${qtyText(p.qty)}<span class="small">평균 ${cash(p.cost / p.qty, s.cur)}</span></dd></div>`).join('')}</dl></div>` : ''}
    ${pics.length ? `<h2>노트 사진</h2><div class="pics">${pics.map(([r, p]) => `<button class="thumb" data-act="photo" data-id="${esc(r)}" data-p="${esc(p)}"><img data-photo="${esc(p)}" alt="노트 사진 크게 보기"></button>`).join('')}</div>` : ''}
    <h2>매매·배당 이력과 메모</h2><ul class="list">${mine.map((r) => row(r, res, true)).join('')}</ul>`;
  const f = $('[data-price]', view);
  if (f) {
    $$('[data-num]', f).forEach(numberInput);
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = C.parseNum(f.price.value), prices = { ...S.state.prices }, change = { prices }, us = isUsd(s);
      const fx = us ? C.parseNum(f.fx.value) : null;
      if (us && v != null && !(fx >= 100 && fx < 10000)) { tell('환율을 확인해 주세요', '1달러가 몇 원인지 적어 주세요. 예: 1,380'); return; }
      if (us && v != null) change.usdRate = { rate: fx, date: today() };
      if (v == null) delete prices[key]; else prices[key] = { price: v, date: today() };
      try { S.commit(change); render(); toast(v == null ? '현재가를 지웠어요.' : '현재가를 저장했어요.'); } catch (x) { tell('저장하지 못했어요', x.message); }
    };
  }
  hydrate(view);
}

/* ---------- ④ 통계 ---------- */
const stat = { mode: 'month', year: +today().slice(0, 4) };
function stats() {
  const picker = accPicker(), recs = pickedTrades(), res = compute(recs), now = +today().slice(0, 4);
  const first = recs.reduce((m, r) => Math.min(m, +r.date.slice(0, 4)), now);
  const p = C.periodStats(recs, res, stat.mode, stat.year), month = stat.mode === 'month';
  const name = (k) => (month ? +k.slice(5) + '월' : k + '년');
  const deal = (s) => (s ? `${money(s.profitK)}<span class="small">${esc(s.stock)}${isUsd(s) ? ` (${C.signedUsd(s.profit)})` : ''} · ${dateText(s.date)}</span>` : '—');
  const skipped = res.sells.filter((s) => s.excess > 0).length;
  view.innerHTML = `${picker}<div class="seg" role="group" aria-label="기간"><button data-act="mode" data-v="month" aria-pressed="${month}">월별</button><button data-act="mode" data-v="year" aria-pressed="${!month}">연별</button></div>
    ${month ? `<div class="step"><button data-act="year" data-v="-1" aria-label="이전 해" ${stat.year <= first ? 'disabled' : ''}>‹</button><strong>${stat.year}년</strong><button data-act="year" data-v="1" aria-label="다음 해" ${stat.year >= now ? 'disabled' : ''}>›</button></div>` : ''}
    <div class="chart" id="c1"><h2>실현손익</h2></div><div class="chart" id="c2"><h2>배당금</h2></div><div class="chart" id="c3"><h2>누적 손익 추이</h2></div>
    <h2>요약</h2><div class="set"><dl class="kv">
      <div><dt>실현손익 합계</dt><dd>${money(p.realizedSum)}</dd></div><div><dt>배당금 합계</dt><dd>${won(p.dividendSum)}</dd></div>
      <div><dt>승률</dt><dd>${p.winRate == null ? '—' : `${C.fmt(p.winRate * 100, 1)}%<span class="small">매도 ${p.count}번 중 이익 ${p.wins}번 · 손실 ${p.losses}번</span>`}</dd></div>
      <div><dt>최대 이익 거래</dt><dd>${deal(p.best)}</dd></div><div><dt>최대 손실 거래</dt><dd>${deal(p.worst)}</dd></div></dl>
      ${skipped ? `<p class="flag">매수 기록이 모자란 매도 ${skipped}건은 모자란 수량만큼 손익에서 빠졌어요.</p>` : ''}</div>
    <details><summary>숫자 표로 보기</summary><div class="scroll set" tabindex="0"><table><thead><tr><th scope="col">${month ? '월' : '연도'}</th><th scope="col">실현손익</th><th scope="col">배당금</th><th scope="col">누적 손익</th></tr></thead><tbody>
      ${p.keys.map((k, i) => `<tr><th scope="row">${name(k)}</th><td>${money(p.realized[i])}</td><td>${won(p.dividend[i])}</td><td>${p.cumulative[i] == null ? '—' : money(p.cumulative[i])}</td></tr>`).join('')}</tbody></table></div></details>`;
  const tick = (k) => (month ? String(+k.slice(5)) : p.keys.length > 6 ? `’${k.slice(2)}` : k);
  const base = { keys: p.keys, name, tick };
  chart($('#c1'), { ...base, values: p.realized, color: (v) => (v < 0 ? 'var(--down)' : 'var(--up)'), signed: true, none: '기록 없음' });
  chart($('#c2'), { ...base, values: p.dividend, color: () => 'var(--div)', none: '기록 없음' });
  chart($('#c3'), { ...base, values: p.cumulative, line: true, signed: true, none: '기록 없음' });
}
function chart(host, o) {
  if (!o.values.some((v) => v)) { host.insertAdjacentHTML('beforeend', `<p class="soft">${o.none}</p>`); return; }
  const W = Math.max(240, host.clientWidth - 2 * parseFloat(getComputedStyle(host).paddingLeft)), H = 190, top = 10, bot = 28;
  const real = o.values.filter((v) => v != null), hi = Math.max(0, ...real), lo = Math.min(0, ...real);
  const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = Math.max(1, [1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) * mag);
  const y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step, ticks = [];
  for (let v = y0; v <= y1 + step / 2; v += step) ticks.push(Math.round(v));
  const fs = Math.min(16, 0.72 * parseFloat(getComputedStyle(document.documentElement).fontSize));
  const left = 8 + fs * 0.66 * Math.max(...ticks.map((t) => shortWon(t).length + (/[만억]/.test(shortWon(t)) ? 0.6 : 0)));
  const y = (v) => top + (y1 - v) / (y1 - y0) * (H - top - bot), slot = (W - left) / o.keys.length, x = (i) => left + slot * (i + 0.5);
  const bw = Math.min(24, slot * 0.66);
  const bar = (v, i) => {
    if (!v) return '';
    const a = y(0), b = y(v), s = v > 0 ? 1 : -1, r = Math.min(4, Math.abs(a - b), bw / 2), l = x(i) - bw / 2;
    return `<path fill="${o.color(v)}" d="M${l} ${a}V${b + s * r}Q${l} ${b} ${l + r} ${b}H${l + bw - r}Q${l + bw} ${b} ${l + bw} ${b + s * r}V${a}Z"/>`;
  };
  const pts = o.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
  const marks = o.line ? `<polyline fill="none" stroke="var(--green)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((p) => p.join()).join(' ')}"/>${pts.map(([a, b]) => `<circle cx="${a}" cy="${b}" r="5" fill="var(--green)" stroke="#fff" stroke-width="2"/>`).join('')}` : o.values.map(bar).join('');
  host.insertAdjacentHTML('beforeend', `<p class="read" aria-live="polite"></p><svg viewBox="0 0 ${W} ${H}" height="${H}" role="group" aria-label="${esc($("h2", host).textContent)} 그래프">
    ${ticks.map((t) => `<line class="${t === 0 ? 'base' : 'grid'}" x1="${left}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text x="${left - 6}" y="${y(t) + 4}" text-anchor="end" font-size="${fs}">${shortWon(t)}</text>`).join('')}
    ${o.keys.map((k, i) => `<text class="t" font-size="${Math.min(fs, slot * 0.66)}" x="${x(i)}" y="${H - 6}" text-anchor="middle">${o.tick(k)}</text>${o.values[i] == null ? '' : `<rect class="hit" data-i="${i}" x="${left + slot * i}" y="0" width="${slot}" height="${H}" tabindex="0" role="button" aria-label="${o.name(k)} ${won(o.values[i])}"/>`}`).join('')}<g class="marks">${marks}</g></svg>`);
  const show = (i) => {
    const v = o.values[i];
    $('.read', host).innerHTML = `${o.name(o.keys[i])} ${o.signed ? money(v) : `<span class="num">${won(v)}</span>`}`;
    $$('.hit', host).forEach((h) => h.classList.toggle('on', +h.dataset.i === i));
    $$('.t', host).forEach((t, j) => t.classList.toggle('on', j === i));
  };
  $$('.hit', host).forEach((h) => { h.onclick = h.onpointerenter = h.onfocus = () => show(+h.dataset.i); });
  let last = o.values.length - 1; while (last > 0 && !(o.line ? o.values[last] != null : o.values[last])) last--;
  show(last);
}

/* ---------- ⑤ 배당·백업함 ---------- */
const cal = { ym: today().slice(0, 7), day: null };
function box(tab = 'cal') {
  const b = (k, t) => `<button data-act="box" data-v="${k}" aria-pressed="${tab === k}">${t}</button>`;
  view.innerHTML = `<div class="seg" role="group" aria-label="보기">${b('cal', '배당 달력')}${b('notes', '노트 사진')}${b('backup', '백업·설정')}</div><div data-box style="margin-top:1rem"></div>`;
  ({ notes: boxNotes, backup: boxBackup }[tab] || boxCal)($('[data-box]', view));
}
function boxCal(el) {
  const [y, m] = cal.ym.split('-').map(Number), picker = accPicker(), divs = pickedTrades().filter((r) => r.type === 'div');
  const inMonth = divs.filter((r) => r.date.startsWith(cal.ym)), sum = (a) => a.reduce((t, r) => t + C.divWon(r), 0);
  const day = (d) => `${cal.ym}-${String(d).padStart(2, '0')}`, first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
  const list = (cal.day ? inMonth.filter((r) => r.date === cal.day) : inMonth).sort(byDate);
  const big = (v) => `<div class="big num" style="--n:${len(won(v))}">${won(v)}</div>`;
  const cells = Array.from({ length: days }, (_, i) => {
    const d = day(i + 1), a = sum(inMonth.filter((r) => r.date === d));
    return `<button data-act="day" data-v="${d}" aria-pressed="${cal.day === d}" class="${d === today() ? 'today' : ''}" aria-label="${m}월 ${i + 1}일${a ? ` 배당 ${won(a)}` : ''}"><span>${i + 1}</span>${a ? `<em>${C.dayWon(a)}</em>` : ''}</button>`;
  });
  el.innerHTML = `${picker}<div class="step"><button data-act="month" data-v="-1" aria-label="이전 달">‹</button><strong>${y}년 ${m}월</strong><button data-act="month" data-v="1" aria-label="다음 달" ${cal.ym >= today().slice(0, 7) ? 'disabled' : ''}>›</button></div>
    <div class="cal">${[...'일월화수목금토'].map((w) => `<div class="w">${w}</div>`).join('')}${'<div class="x"></div>'.repeat(first)}${cells.join('')}</div>
    <dl class="totals"><div class="card"><dt>${m}월 배당</dt><dd>${big(sum(inMonth))}</dd></div><div class="card"><dt>${y}년 배당 합계</dt><dd>${big(sum(divs.filter((r) => r.date.startsWith(y + '-'))))}</dd></div></dl>
    <h2>${cal.day ? dateText(cal.day) : `${m}월`} 입금 내역</h2>
    ${list.length ? `<ul class="list">${list.map((r) => row(r, { results: new Map() }, true)).join('')}</ul>` : '<p class="empty">입금된 배당이 없어요.</p>'}
    ${cal.day && cal.day > today() ? '' : `<button class="btn main wide" style="margin-top:14px" data-act="new-div" ${cal.day ? `data-date="${cal.day}"` : ''}>+ ${cal.day ? `${+cal.day.slice(8)}일 ` : ''}배당 적기</button>`}`;
}
function boxNotes(el) {
  const items = [...S.state.records].sort(byDate).flatMap((r) => r.photos.map((p) => [r, p]));
  el.innerHTML = `<button class="btn main wide" data-act="new-note">+ 노트 사진 넣기</button><h2>모은 사진 ${items.length}장</h2>
    ${items.length ? `<div class="album">${items.map(([r, p]) => `<button data-act="photo" data-id="${esc(r.id)}" data-p="${esc(p)}"><img data-photo="${esc(p)}" alt=""><b>${esc(r.type === 'note' ? r.memo || '노트' : `${r.stock} ${C.TYPE_NAME[r.type]}`)}</b><br><span class="small">${dateText(r.date)}</span></button>`).join('')}</div>`
    : '<p class="empty">아직 넣은 사진이 없어요.</p>'}`;
  hydrate(el);
}
function boxBackup(el) {
  const s = S.state.settings, b = backupInfo();
  el.innerHTML = `<section class="set"><h2>글자 크기</h2><div class="seg" role="group" aria-label="글자 크기">${[['normal', '보통'], ['large', '크게'], ['xlarge', '아주 크게']].map(([k, t]) => `<button data-act="size" data-v="${k}" aria-pressed="${s.fontSize === k}">${t}</button>`).join('')}</div></section>
    <section class="set"><h2>백업</h2><p><b>${b.text}</b>${b.fresh ? ` 백업하지 않은 기록 ${b.fresh}건.` : ''}</p>
      <button class="btn main wide" data-act="save-json">백업 파일 저장</button>
      ${shareable() ? '<button class="btn wide" data-act="share-json">카톡·메일로 백업 보내기</button>' : ''}
      <button class="btn wide" data-act="save-csv">엑셀용 표 저장 (CSV)</button></section>
    <section class="set"><h2>불러오기</h2><label class="btn wide file">파일 확인·불러오기<input type="file" data-import></label></section>
    ${accounts().length ? `<section class="set"><h2>계좌 이름 바꾸기</h2><p>「박채원 키움」처럼 이름과 증권사를 띄어 적으면 이름으로 찾기 쉬워요.</p><form data-rename style="display:grid;gap:.9rem"><button type="button" class="btn" data-which>바꿀 계좌 고르기</button><label class="field" hidden>새 이름<input name="to" maxlength="40" autocomplete="off"></label><button class="btn main" hidden>이름 바꾸기</button></form></section>` : ''}
    <section class="set"><h2>수수료·세금</h2><label class="switch"><span>손익에서 수수료·세금 빼기</span><input type="checkbox" role="switch" data-fee ${s.feeOn ? 'checked' : ''}></label>
      ${s.feeOn ? `
      <form data-rates class="filters" style="margin:0"><label class="field">수수료율 (%)<input inputmode="decimal" name="feeRate" value="${s.feeRate}"></label><label class="field">매도 세율 (%)<input inputmode="decimal" name="taxRate" value="${s.taxRate}"></label><label class="field">미국 수수료율 (%)<input inputmode="decimal" name="usFeeRate" value="${s.usFeeRate}"></label><button class="btn full">비율 저장</button></form>
` : ''}</section>`;
  const set = (settings) => { try { S.commit({ settings: { ...S.state.settings, ...settings } }); return true; } catch (x) { tell('저장하지 못했어요', x.message); return false; } };
  $('[data-fee]', el).onchange = (e) => { set({ feeOn: e.target.checked }); render(); $('[data-fee]').focus({ preventScroll: true }); };
  const rn = $('[data-rename]', el);
  if (rn) {
    let from = null;
    $('[data-which]', rn).onclick = async () => {
      const a = await chooseAccounts({ one: true, title: '바꿀 계좌' }); if (a == null || !rn.isConnected) return;
      from = a; $('[data-which]', rn).textContent = a; rn.to.value = a; $$('[hidden]', rn).forEach((x) => { x.hidden = false; }); rn.to.focus();
    };
    rn.onsubmit = async (e) => {
      e.preventDefault(); if (from == null) return;
      if (!rn.to.value.trim()) { tell('새 이름을 적어 주세요', '예: 박채원 키움'); return; }
      const to = C.sameAccount(rn.to.value, accounts().filter((a) => a !== from)); // 띄어쓰기만 다른 계좌가 있으면 그 계좌로 합친다
      if (to === from) { tell('이름이 그대로예요', '새 이름을 적어 주세요.'); return; }
      const same = trades().filter((r) => r.account === from).length, join = accounts().includes(to);
      if (!(await ask(join ? '두 계좌를 합칠까요?' : '계좌 이름을 바꿀까요?', `「${from}」의 기록 ${same}건을 「${to}」(으)로 바꿔요.${join ? '\n이미 있는 계좌라서 두 계좌의 기록이 합쳐지고, 평균단가도 합쳐서 계산돼요.' : ''}`, [[true, join ? '합치기' : '바꾸기', 'main'], [false, '그만두기']]))) return;
      try {
        const undo = change(S.state.records.map((r) => (r.account === from ? { ...r, account: to, updatedAt: Date.now() } : r)), S.state.lastAccount === from ? { lastAccount: to } : {});
        pickedAccs = []; if (logDraft?.account === from) logDraft.account = to;
        render(); toast(`${same}건의 계좌 이름을 바꿨어요.`, undo);
      } catch (x) { tell('바꾸지 못했어요', x.message); }
    };
  }
  const f = $('[data-rates]', el);
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const a = C.parseNum(f.feeRate.value), t = C.parseNum(f.taxRate.value), u = C.parseNum(f.usFeeRate.value);
    if ([a, t, u].some((v) => v == null || v < 0 || v > 10)) { tell('비율을 확인해 주세요', '0에서 10 사이의 숫자로 적어 주세요. 예: 0.015'); return; }
    if (set({ feeRate: a, taxRate: t, usFeeRate: u })) { render(); toast('비율을 저장했어요.'); }
  };
  $('[data-import]', el).onchange = (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) importFile(file); };
}

const backupFile = (text, ext = 'json') => new File([text], `주식노트_백업_${today()}.${ext}`, { type: ext === 'json' ? 'application/json' : 'text/plain' });
// 안드로이드 크롬은 .json 공유를 막으므로 같은 내용을 .txt 로 보낸다. 불러오기는 둘 다 된다.
const shareable = () => ['json', 'txt'].find((e) => navigator.canShare?.({ files: [backupFile('{}', e)] }));
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function saveJSON(share) {
  try {
    const { text, now } = await S.makeBackup();
    if (share) await navigator.share({ files: [backupFile(text, shareable())] });
    else download(backupFile(text), `주식노트_백업_${today()}.json`);
    S.commit({ lastBackup: now }); render(); toast(share ? '백업 파일을 보냈어요.' : '백업 파일을 저장했어요. 「다운로드」 폴더에서 확인하세요.');
  } catch (x) { if (x.name !== 'AbortError') tell('백업하지 못했어요', share ? '「백업 파일 저장」을 눌러 저장한 뒤 그 파일을 보내 주세요.' : x.message || '잠시 뒤 다시 해 주세요.'); }
}
async function importFile(file) {
  try {
    const buf = await file.arrayBuffer(); let text;
    // 한글 엑셀은 CSV를 CP949로 저장하는 경우가 많다.
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('euc-kr').decode(buf); }
    if (/^\ufeff?\s*\{/.test(text)) {
      let b; try { b = S.readBackup(text); } catch (x) { throw new Error(x instanceof SyntaxError ? '파일이 깨져 있어 읽을 수 없어요.' : x.message); }
      const last = b.records.reduce((m, r) => (r.date > m ? r.date : m), ''), at = b.exportedAt && new Date(b.exportedAt);
      const head = `${at ? `백업한 날: ${at.getFullYear()}년 ${at.getMonth() + 1}월 ${at.getDate()}일\n` : ''}${last ? `가장 최근 기록: ${dateText(last)}\n` : ''}파일: 기록 ${b.records.length}건, 사진 ${b.photos.length}장\n지금 이 기기: 기록 ${S.state.records.length}건${b.skipped ? `\n\n읽을 수 없는 기록 ${b.skipped}건은 빠져요.` : ''}`;
      const how = S.state.records.length ? await ask('백업을 불러올까요?', head,
        [['merge', '지금 기록에 합치기', 'main'], ['replace', '지금 기록을 지우고 바꾸기', 'danger'], [null, '그만두기']])
        : await ask('백업을 불러올까요?', head, [['replace', '불러오기', 'main'], [null, '그만두기']]);
      if (!how) return;
      const n = S.state.records.length;
      if (how === 'replace' && n && !(await ask('지금 기록을 지울까요?', `이 기기의 기록 ${n}건을 지우고 파일의 기록 ${b.records.length}건으로 바꿔요.`, [[false, '그만두기', 'main'], [true, '지우고 바꾸기', 'danger']]))) return;
      const before = S.state;
      await S.restore(b, how);
      const after = S.state; if (how === 'replace') dropDraft();
      applySize(); render();
      toast('불러왔어요.', () => {
        if (S.state !== after) { toast('그 뒤에 바뀐 내용이 있어 되돌릴 수 없어요.'); return; }
        S.commit(before); applySize(); render(); toast('되돌렸어요.');
      });
      return;
    }
    const noId = new Set(), { records, errors } = C.fromCSV(text, () => { const id = S.newId(); noId.add(id); return id; });
    const { records: merged, added, changed: edited, skipped } = C.mergeCSV(S.state.records, records, noId, S.newId);
    const bad = errors.length ? `\n\n읽지 못한 줄 ${errors.length}개는 빠져요.\n${errors.slice(0, 5).map((e) => `${e.line}번째 줄: ${e.why}`).join('\n')}` : '';
    if (!added && !edited) { await tell('불러올 새 기록이 없어요', `파일의 내용이 지금 기록과 같아요.${bad}`); return; }
    if (!(await ask('표를 불러올까요?', `새 기록 ${added}건을 더하고, 달라진 기록 ${edited}건을 파일 내용으로 바꿔요.${skipped ? `\n이미 있는 거래 ${skipped}건은 건너뛰어요.` : ''}${bad}`, [[true, '불러오기', 'main'], [false, '그만두기']]))) return;
    const undo = change(merged); render(); toast(`${added + edited}건을 불러왔어요.`, undo);
  } catch (x) { tell('불러오지 못했어요', x.message || '파일을 확인해 주세요.'); }
}

/* ---------- 이동과 누르기 ---------- */
/* ---------- 도움말 ---------- */
function help() {
  view.innerHTML = '<label class="field">도움말 찾기<input type="search" placeholder="예: 환율, 백업, 수익률"></label><div data-help></div>';
  const show = (q) => {
    const hit = findHelp(q);
    $('[data-help]', view).innerHTML = hit.length ? hit.map(([t, body]) => `<details class="help" ${q.trim() && hit.length <= 3 ? 'open' : ''}><summary>${esc(t)}</summary><ul>${body.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>`).join('')
      : '<p class="empty" role="status" style="margin-top:12px">찾는 내용이 없어요.</p>';
  };
  $('input', view).oninput = (e) => show(e.target.value);
  show('');
}

const scan = () => scanPage(view, { $, $$, esc, commas, numberInput, accounts, stockList, lastFx, dateText, ask, tell, toast, change, okWithShortage, showPicture, accountHints, chooseAccounts, compute });
const titles = { scan: '캡처 읽기', help: '도움말', home: '주식 노트', log: '매매일지', stocks: '종목별 성적표', stats: '통계', box: '배당·백업함' };
const applySize = () => { document.documentElement.dataset.size = S.state.settings.fontSize; };
function route() {
  const [name, arg] = location.hash.slice(2).split('/');
  let key = arg; try { key = arg && decodeURIComponent(arg); } catch { /* 잘못된 주소 */ }
  return name === 'stock' ? [name, key] : [titles[name] ? name : 'home', key];
}
function render() {
  if (S.blocked) {
    view.innerHTML = '<p class="notice warn"><b>브라우저가 저장을 막아 두어 기록할 수 없어요.</b>크롬 설정의 「사이트 설정」에서 쿠키와 사이트 데이터 저장을 허용한 뒤 다시 열어 주세요.</p>';
    return;
  }
  const [name, arg] = route(), y = scrollY;
  ({ home, log, stocks, stock, stats, box, help, scan })[name](arg);
  $('#title').textContent = name === 'stock' ? compute().stocks.get(arg)?.name ?? '' : titles[name];
  $('.back').hidden = !['stock', 'help', 'scan'].includes(name);
  $('.helplink').hidden = name === 'help';
  $$('.tabs a').forEach((a) => { if (a.hash === '#/' + ({ stock: 'stocks', scan: 'log' }[name] || name)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  scrollTo(0, y);
}
const acts = {
  back: () => { const at = route()[0]; if (at === 'help' || at === 'scan') { if (moved) history.back(); else location.hash = at === 'scan' ? '#/log' : '#/home'; } else if (history.state?.fromList) history.back(); else location.replace('#/stocks'); },
  edit: (b) => { const r = S.state.records.find((x) => x.id === b.dataset.id); if (r) openSheet(r); },
  'new-div': (b) => openSheet(null, { type: 'div', date: b.dataset.date }),
  'new-note': () => openSheet(null, 'note'),
  photo: (b) => openViewer(b.dataset.id, b.dataset.p),
  sort: () => { filter.asc = !filter.asc; logList(); },
  more: () => { filter.limit += 40; logList(); },
  accs: async () => { const v = await chooseAccounts({ chosen: pickedAccs }); if (v) setPicked(v); },
  'acc-all': () => setPicked([]),
  mode: (b) => { stat.mode = b.dataset.v; render(); },
  year: (b) => { stat.year += +b.dataset.v; render(); },
  month: (b) => { const [y, m] = cal.ym.split('-').map(Number), d = new Date(y, m - 1 + +b.dataset.v, 1); cal.ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; cal.day = null; render(); },
  day: (b) => { cal.day = cal.day === b.dataset.v ? null : b.dataset.v; render(); },
  box: (b) => { location.hash = '#/box/' + b.dataset.v; },
  size: (b) => { try { S.commit({ settings: { ...S.state.settings, fontSize: b.dataset.v } }); applySize(); render(); } catch (x) { tell('저장하지 못했어요', x.message); } },
  'save-json': () => saveJSON(false), 'share-json': () => saveJSON(true),
  'save-broken': () => { const x = S.brokenCopy(); if (x) { download(new Blob([x.text], { type: 'text/plain;charset=utf-8' }), `주식노트_원본_${today()}.txt`); toast('원본을 저장했어요. 「다운로드」 폴더에서 확인하세요.'); } },
  'hide-broken': () => { const x = S.brokenCopy(); if (x) { try { S.hideBroken(x.key); } catch { /* 공간이 없으면 알림만 남는다 */ } render(); } },
  'save-csv': () => { download(new Blob([C.toCSV(S.state.records)], { type: 'text/csv;charset=utf-8' }), `주식노트_표_${today()}.csv`); toast('엑셀용 표를 저장했어요. 사진은 들어 있지 않아요.'); },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const again = `[data-act="${b.dataset.act}"]${b.dataset.v ? `[data-v="${CSS.escape(b.dataset.v)}"]` : ''}`;
  acts[b.dataset.act](b);
  // 다시 그린 뒤에도 키보드 초점을 제자리에 둔다.
  if (!b.isConnected && !$('dialog[open]')) $(again)?.focus({ preventScroll: true });
});
let moved = false; // 앱 안에서 옮겨 온 적이 있는지 (도움말의 뒤로 가기)
let here = location.hash;
addEventListener('hashchange', () => {
  // 목록에서 들어온 종목 화면이면 표시해 둔다. 「뒤로」가 폰의 뒤로 가기와 똑같이 움직인다.
  if (here === '#/stocks' && route()[0] === 'stock') history.replaceState({ fromList: true }, '');
  here = location.hash;
  moved = true; $$('dialog[open]').forEach((d) => d.close()); render(); scrollTo(0, 0); });
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; if (route()[0] === 'stats') render(); } });
S.onOtherTab(() => { applySize(); if (!$('dialog[open]')) render(); });

applySize(); render();
// 지우거나 뺀 사진은 되돌리기를 위해 남겨 두었다가, 다음에 앱을 열 때 정리한다.
if (!S.blocked) S.dropUnusedPhotos().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker?.register('sw.js').catch(() => {});
