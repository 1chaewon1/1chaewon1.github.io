// 사진 속 글자를 이 기기 안에서 읽는다. 사진은 어디로도 보내지 않는다.
const here = (f) => new URL('ocr/' + f, import.meta.url).href;
let worker = null, onProgress = () => {};

async function engine() {
  if (worker) return worker;
  try {
    const T = (await import('./ocr/tesseract.esm.min.js')).default;
    const w = await T.createWorker(['kor', 'eng'], 1, {
      workerPath: here('worker.min.js'), corePath: here('core.wasm.js'), langPath: here('').replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none',
      logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress); }, errorHandler: () => {},
    });
    await w.setParameters({ tessedit_pageseg_mode: '6' });
    return (worker = w);
  } catch { throw new Error('글자 읽기 도구를 받지 못했어요. 인터넷에 연결한 뒤 다시 해 주세요.'); }
}
export async function closeReader() { const w = worker; worker = null; await w?.terminate(); }

const mostColor = (a) => {
  const count = new Map(); let bg = 0, most = 0;
  for (let i = 0; i < a.length; i += 148) { const c = (a[i] >> 3) << 10 | (a[i + 1] >> 3) << 5 | a[i + 2] >> 3; count.set(c, (count.get(c) || 0) + 1); }
  for (const [c, n] of count) if (n > most) { bg = c; most = n; }
  return [(bg >> 10) * 8 + 4, (bg >> 5 & 31) * 8 + 4, (bg & 31) * 8 + 4];
};
/** 글자가 있는 세로 구간들. 가로줄(구분선)은 글자로 치지 않는다. */
function inkColumns({ data: a }, w, h) {
  const [r, g, b] = mostColor(a), pad = Math.round(w * 0.015), runs = [];
  for (let x = 0; x < w; x++) {
    let n = 0; for (let y = 0; y < h; y++) { const i = (y * w + x) * 4; if (Math.abs(a[i] - r) + Math.abs(a[i + 1] - g) + Math.abs(a[i + 2] - b) > 60) n++; }
    if (n <= Math.max(4, h * 0.03)) continue;
    const last = runs.at(-1); if (last && x - last[1] < w * 0.06) last[1] = x + 1; else runs.push([x, x + 1]);
  }
  const out = runs.length ? runs.map(([p, q]) => [Math.max(0, p - pad), Math.min(w, q + pad)]) : [[0, w]];
  out.bg = `rgb(${r},${g},${b})`; return out;
}

/** 가장 넓은 색을 배경으로 보고, 배경과 다른 만큼 진하게 칠한다. 어두운 화면과 빨강·파랑 글자도 읽힌다. */
function toInk(g, w, h) {
  const d = g.getImageData(0, 0, w, h), a = d.data, [r, gr, b] = mostColor(a);
  for (let i = 0; i < a.length; i += 4) {
    const m = Math.max(Math.abs(a[i] - r), Math.abs(a[i + 1] - gr), Math.abs(a[i + 2] - b));
    a[i] = a[i + 1] = a[i + 2] = 255 - Math.min(255, Math.max(0, m - 8) * 1.35); a[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
}

/** → { lines, crop(y0, y1) } crop은 원본 사진에서 그 줄들만 오려 낸 그림 주소를 준다. */
export async function readPhoto(file, progress) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    try { await img.decode(); } catch { throw new Error('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.'); }
    const W = img.naturalWidth, H = img.naturalHeight;
    let k = W < 900 ? 1080 / W : W > 1600 ? 1600 / W : 1;
    k = Math.min(k, Math.sqrt(14e6 / (W * H)), 16000 / H);
    if (W * k < 600 && H > W * 3) throw new Error('사진이 너무 길어요. 화면을 나누어 캡처해 주세요.');
    const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    toInk(g, c.width, c.height);
    const w = await engine(); onProgress = progress;
    const { data } = await w.recognize(c, {}, { blocks: true, text: false });
    c.width = c.height = 0;
    const lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
      .map((l) => ({ text: l.text, words: l.words.map((x) => ({ t: x.text, ...x.bbox })) })).sort((a, b) => (a.words[0]?.y0 ?? 0) - (b.words[0]?.y0 ?? 0));
    const crop = async (y0, y1) => {
      const top = Math.round(Math.max(0, (y0 - 14) / k)), high = Math.round(Math.min(H - top, (y1 - y0 + 28) / k));
      const src = document.createElement('canvas'); src.width = W; src.height = Math.max(1, high);
      const g2 = src.getContext('2d', { willReadFrequently: true }); g2.drawImage(img, 0, top, W, high, 0, 0, W, high);
      // 글자가 하나도 없는 세로 여백만 좁혀서, 좁은 화면에서도 글자가 크게 보이게 한다.
      const parts = inkColumns(g2.getImageData(0, 0, W, src.height), W, src.height), gap = Math.round(W * 0.03);
      const width = parts.reduce((n, [x0, x1]) => n + x1 - x0, 0) + gap * (parts.length - 1), s = Math.min(1, 1000 / width), o = document.createElement('canvas');
      o.width = Math.round(width * s); o.height = Math.max(1, Math.round(high * s));
      const go = o.getContext('2d'); go.fillStyle = parts.bg; go.fillRect(0, 0, o.width, o.height);
      let x = 0; for (const [x0, x1] of parts) { go.drawImage(src, x0, 0, x1 - x0, src.height, x * s, 0, (x1 - x0) * s, o.height); x += x1 - x0 + gap; }
      const blob = await new Promise((ok) => o.toBlob(ok, 'image/jpeg', 0.85)); return blob && URL.createObjectURL(blob);
    };
    return { lines, crop };
  } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
}
