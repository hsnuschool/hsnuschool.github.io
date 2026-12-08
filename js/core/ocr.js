// OCR 共用：在 Web Worker 中執行 Tesseract（本機辨識，不上傳）
const WORKER_URL = new URL('../../vendor/tesseract/ocr-worker.js', import.meta.url).href;
let worker = null, seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(WORKER_URL);
  worker.onmessage = e => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.ok ? p.resolve(e.data) : p.reject(new Error(e.data.error)); };
  worker.onerror = e => { for (const p of pending.values()) p.reject(new Error('OCR 引擎載入失敗：' + (e.message || ''))); pending.clear(); worker = null; };
  return worker;
}
function call(msg, transfer) {
  const id = ++seq, w = getWorker();
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); w.postMessage({ id, ...msg }, transfer || []); });
}
export function stopOcr() { if (worker) { worker.terminate(); worker = null; for (const p of pending.values()) p.reject(new DOMException('取消', 'AbortError')); pending.clear(); } }

export const OCR_LANGS = [
  ['chi_tra+eng', '繁體中文＋英文'],
  ['chi_tra_vert', '繁體中文（直排）'],
  ['eng', '英文'],
  ['jpn+eng', '日文＋英文'],
  ['chi_tra+jpn+eng', '中文＋日文＋英文（較慢）'],
];

// 中文字之間不需要空格：整理 Tesseract 輸出
export function tidyCJK(text) {
  const cjk = '\\u3000-\\u303f\\u3040-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef';
  const FW = { ',': '，', ':': '：', ';': '；', '!': '！', '?': '？', '(': '（', ')': '）' };
  return text
    .replace(new RegExp(`([${cjk}])[ \\t]*([,:;!?()])[ \\t]*`, 'g'), (m, a, p) => a + FW[p])
    .replace(new RegExp(`[ \\t]*([,:;!?()])[ \\t]*(?=[${cjk}])`, 'g'), (m, p) => FW[p])
    .replace(new RegExp(`([${cjk}])[ \\t]+(?=[${cjk}])`, 'g'), '$1')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// canvas 或 Blob → 文字
export async function recognize(img, { langs = 'chi_tra+eng', psm = 3 } = {}) {
  let blob = img;
  if (!(img instanceof Blob)) blob = await new Promise(r => img.toBlob(r, 'image/png'));
  const buf = await blob.arrayBuffer();
  const res = await call({ type: 'recognize', langs, psm: langs.includes('vert') ? 5 : psm, image: buf }, [buf]);
  return { text: tidyCJK(res.text || ''), conf: res.conf };
}

// 圖片前處理：放大過小的圖、轉灰階，提高辨識率
export function prepCanvas(source, w, h, { minSide = 2200, maxSide = 3600 } = {}) {
  const long = Math.max(w, h);
  const k = long < minSide ? minSide / long : long > maxSide ? maxSide / long : 1;
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.filter = 'grayscale(1) contrast(1.15)'; g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}
