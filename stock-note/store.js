// 저장소: 기록·설정은 localStorage, 사진은 IndexedDB. 서버로 보내는 것은 없다.
import { DEFAULT_SETTINGS, invalidReason, cleanRecord, parseDate } from './calc.js';

const KEY = 'stock-note-v1', BROKEN = KEY + '-broken-', SEEN = 'stock-note-broken-seen';
const blank = () => ({ records: [], prices: {}, usdRate: null, settings: { ...DEFAULT_SETTINGS }, lastBackup: null, lastAccount: '' });

export let blocked = false; // 브라우저가 저장을 막아 둔 상태
export let state = load();

function load() {
  let raw;
  try { raw = localStorage.getItem(KEY); } catch { blocked = true; }
  if (!raw) return blank();
  try { return { ...blank(), ...sanitize(JSON.parse(raw)) }; } catch {
    // 읽지 못한 원본은 덮어쓰지 않고 다른 이름으로 옮겨 둔다. (옮기므로 저장 공간이 더 들지 않는다)
    try { localStorage.removeItem(KEY); localStorage.setItem(BROKEN + Date.now(), raw); } catch { localStorage.setItem(KEY, raw); blocked = true; }
    return blank();
  }
}
/** 읽지 못해 옮겨 둔 원본들의 이름, 오래된 것부터 */
const brokenKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(BROKEN)).sort();
/** 아직 알림을 닫지 않은 가장 최근 원본 */
export function brokenCopy() {
  const k = brokenKeys().at(-1);
  return k && localStorage.getItem(SEEN) !== k ? { key: k, text: localStorage.getItem(k) } : null;
}
export const hideBroken = (key) => localStorage.setItem(SEEN, key);
export function reload() { state = load(); }

function sanitize(d) {
  if (!d || !Array.isArray(d.records)) throw new Error('이 앱의 백업 파일이 아니에요.');
  const s = d.settings || {}, rate = (v, def) => (Number.isFinite(v) && v >= 0 && v < 100 ? v : def);
  const prices = Object.create(null);
  for (const [k, p] of Object.entries(d.prices || {})) {
    if (p && Number.isFinite(p.price) && p.price >= 0) prices[k] = { price: p.price, date: parseDate(p.date) };
  }
  return {
    records: d.records.filter((r) => !invalidReason(r)).map((r) => cleanRecord(r)),
    prices: { ...prices },
    usdRate: d.usdRate && Number.isFinite(d.usdRate.rate) && d.usdRate.rate > 0 ? { rate: d.usdRate.rate, date: parseDate(d.usdRate.date) } : null,
    settings: {
      feeOn: s.feeOn === true, feeRate: rate(s.feeRate, DEFAULT_SETTINGS.feeRate), taxRate: rate(s.taxRate, DEFAULT_SETTINGS.taxRate), usFeeRate: rate(s.usFeeRate, DEFAULT_SETTINGS.usFeeRate),
      fontSize: ['normal', 'large', 'xlarge'].includes(s.fontSize) ? s.fontSize : 'normal',
    },
    lastBackup: Number(d.lastBackup) || null,
    lastAccount: String(d.lastAccount || ''),
  };
}

/** 바꾼 내용을 저장한다. 저장에 실패하면 화면 상태도 되돌리고 오류를 던진다. */
export function commit(change) {
  const next = { ...state, ...change };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {
    throw new Error('저장 공간이 부족해 저장하지 못했어요. 백업 후 공간을 비워 주세요.');
  }
  state = next;
  navigator.storage?.persist?.().catch(() => {});
}
export function onOtherTab(fn) {
  addEventListener('storage', (e) => { if (e.key === KEY) { reload(); fn(); } });
}
export const newId = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');

/* ---------- 사진 ---------- */
let dbp;
function db() {
  return dbp ||= new Promise((ok, no) => {
    const q = indexedDB.open('stock-note-photos', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('photos');
    q.onsuccess = () => ok(q.result);
    q.onerror = () => { dbp = null; no(q.error); };
  });
}
async function tx(mode, work) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction('photos', mode), out = work(t.objectStore('photos'));
    t.oncomplete = () => ok(out?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
export const putPhotos = (list) => tx('readwrite', (s) => { for (const p of list) s.put(p.blob, p.id); });
export const getPhoto = (id) => tx('readonly', (s) => s.get(id));
export const delPhotos = (ids) => tx('readwrite', (s) => { for (const id of ids) s.delete(id); });
const photoIds = () => tx('readonly', (s) => s.getAllKeys());

/** 노트 글씨가 읽히는 크기로 줄여 저장 공간을 아낀다. */
export async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url;
    await img.decode();
    const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw 0;
    return blob;
  } catch { throw new Error('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.'); } finally { URL.revokeObjectURL(url); }
}

/* ---------- 백업 ---------- */
const toDataURL = (blob) => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob);
});
function toBlob(u) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(u);
  if (!m) return null;
  return new Blob([Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))], { type: m[1] });
}

export async function makeBackup() {
  const photos = {}, ids = state.records.flatMap((r) => r.photos);
  for (const id of ids) { const b = await getPhoto(id); if (b) photos[id] = await toDataURL(b); }
  const now = Date.now();
  return { now, text: JSON.stringify({ app: 'stock-note', version: 1, exportedAt: now, ...state, lastBackup: now, photos }) };
}
export function readBackup(text) {
  const d = JSON.parse(text);
  if (d?.app !== 'stock-note') throw new Error('이 앱의 백업 파일이 아니에요.');
  const clean = sanitize(d);
  const photos = Object.entries(d.photos || {}).map(([id, u]) => ({ id, blob: toBlob(String(u)) })).filter((p) => p.blob);
  return { ...clean, photos, exportedAt: Number(d.exportedAt) || null, skipped: d.records.length - clean.records.length };
}
export async function restore(b, mode) {
  if (b.photos.length) await putPhotos(b.photos);
  if (mode === 'replace') {
    commit({ records: b.records, prices: b.prices, usdRate: b.usdRate, settings: b.settings, lastBackup: b.exportedAt, lastAccount: b.lastAccount });
  } else {
    // 같은 기록은 더 나중에 고친 쪽을 남긴다.
    const m = new Map(state.records.map((r) => [r.id, r]));
    for (const r of b.records) if (!m.has(r.id) || m.get(r.id).updatedAt < r.updatedAt) m.set(r.id, r);
    // 현재가와 환율도 더 나중에 적은 쪽을 남긴다. 날짜가 같으면 이 기기의 값을 쓴다.
    const newer = (mine, theirs) => (mine && !(theirs && (theirs.date || '') > (mine.date || '')) ? mine : theirs);
    const prices = { ...state.prices }; for (const [k, p] of Object.entries(b.prices)) prices[k] = newer(Object.hasOwn(prices, k) ? prices[k] : null, p);
    commit({ records: [...m.values()], prices, usdRate: newer(state.usdRate, b.usdRate) });
  }
  // 바뀌기 전 사진은 되돌리기를 위해 두고, 다음에 앱을 열 때 정리한다.
}
export async function dropUnusedPhotos() {
  if (brokenKeys().length) return; // 읽지 못한 기록에 딸린 사진일 수 있다
  const used = new Set(state.records.flatMap((r) => r.photos));
  const extra = (await photoIds()).filter((id) => !used.has(id));
  if (extra.length) await delPhotos(extra);
}
