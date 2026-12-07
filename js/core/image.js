// 圖片解碼、編碼與壓縮共用函式（全部在瀏覽器內執行）
import { getHeic2any } from './loader.js';

export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.HEIC,.HEIF';

export async function isHeic(file) {
  if (/\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type)) return true;
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const brand = String.fromCharCode(...head.slice(4, 12));
    return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(brand);
  } catch { return false; }
}

// 回傳 { source: ImageBitmap|HTMLImageElement, width, height, close() }
export async function decodeImage(file) {
  const heic = await isHeic(file);
  // 1. 瀏覽器原生解碼（Safari 可直接解碼 HEIC）
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close && bmp.close() };
  } catch (e) { /* 繼續嘗試 */ }
  try {
    const img = await loadImgEl(file);
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(img.src) };
  } catch (e) {
    if (!heic) throw new Error('無法讀取此圖片格式或檔案已損毀');
  }
  // 2. HEIC 後備解碼器
  let heic2any;
  try { heic2any = await getHeic2any(); }
  catch { throw new Error('此瀏覽器無法直接讀取 HEIC，且無法載入解碼程式（請確認網路連線，或改用 iPhone／Mac 的 Safari）'); }
  let out = await heic2any({ blob: file, toType: 'image/png' });
  if (Array.isArray(out)) out = out[0];
  const bmp = await createImageBitmap(out);
  return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close && bmp.close() };
}

function loadImgEl(blob) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res(img);
    img.onerror = () => { URL.revokeObjectURL(img.src); rej(new Error('decode')); };
    img.src = URL.createObjectURL(blob);
  });
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function releaseCanvas(c) { if (c) { c.width = 0; c.height = 0; } }

// 將圖片畫到指定大小的畫布（JPG 需要背景色）
export function drawToCanvas(img, w, h, { background = null, smoothing = 'high' } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = smoothing;
  ctx.drawImage(img.source || img, 0, 0, c.width, c.height);
  return c;
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.9) {
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('此瀏覽器無法輸出 ' + type))), type, quality));
}

export const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

let webpOk;
export function supportsWebpEncode() {
  if (webpOk == null) {
    const c = makeCanvas(1, 1);
    webpOk = c.toDataURL('image/webp').startsWith('data:image/webp');
  }
  return webpOk;
}

// 壓縮到目標大小：先調整品質（二分搜尋），仍太大就逐步縮小尺寸
export async function encodeToTarget(img, { targetBytes, type = 'image/jpeg', maxSide = 0, background = '#ffffff', minQuality = 0.3, signal } = {}) {
  let w = img.width, h = img.height;
  if (maxSide && Math.max(w, h) > maxSide) { const s = maxSide / Math.max(w, h); w *= s; h *= s; }
  if (type === 'image/png') type = 'image/jpeg';
  let best = null;
  for (let round = 0; round < 12; round++) {
    const c = drawToCanvas(img, w, h, { background: type === 'image/jpeg' ? background : null });
    let lo = minQuality, hi = 0.95, found = null;
    const atMin = await canvasToBlob(c, type, lo);
    if (atMin.size <= targetBytes) {
      found = atMin;
      for (let i = 0; i < 7; i++) {
        if (signal && signal.aborted) throw new DOMException('取消', 'AbortError');
        const q = (lo + hi) / 2;
        const b = await canvasToBlob(c, type, q);
        if (b.size <= targetBytes) { found = b; lo = q; } else hi = q;
      }
    }
    if (!best || atMin.size < best.size) best = atMin;
    const cw = c.width, ch = c.height;
    releaseCanvas(c);
    if (found) return { blob: found, width: cw, height: ch, reached: true };
    const ratio = Math.sqrt(targetBytes / atMin.size) * 0.95;
    const s = Math.min(0.85, Math.max(0.4, ratio));
    w *= s; h *= s;
    if (w < 16 || h < 16) break;
  }
  return { blob: best, width: Math.round(w), height: Math.round(h), reached: false };
}

export function fitSize(w, h, maxW, maxH) {
  const s = Math.min(maxW ? maxW / w : Infinity, maxH ? maxH / h : Infinity, 1e9);
  return s === Infinity ? [w, h] : [Math.round(w * s), Math.round(h * s)];
}
