import { h, toolHeader, field, segmented, numberInput, checkbox, formatBytes } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPDFLib } from '../core/loader.js';
import { canvasToBlob, makeCanvas, releaseCanvas } from '../core/image.js';
import { openPdfjs, renderPage } from './pdf-to-image.js';
import { stripJpeg } from './exif-strip.js';

export const LEVELS = {
  high: { maxSide: 2400, q: 0.85, label: '高畫質' },
  standard: { maxSide: 1700, q: 0.72, label: '標準壓縮' },
  max: { maxSide: 1100, q: 0.55, label: '最大壓縮' },
};

// ASCII85 解碼（部分軟體產生的 PDF 會以此包裝圖片資料）
function ascii85(bytes) {
  const out = [];
  let tuple = 0, n = 0;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 0x7E) break; // ~>
    if (c <= 0x20) continue;
    if (c === 0x7A && n === 0) { out.push(0, 0, 0, 0); continue; } // z
    tuple = tuple * 85 + (c - 33); n++;
    if (n === 5) { out.push((tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255); tuple = 0; n = 0; }
  }
  if (n > 0) {
    for (let k = n; k < 5; k++) tuple = tuple * 85 + 84;
    const b = [(tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255];
    out.push(...b.slice(0, n - 1));
  }
  return new Uint8Array(out);
}

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}

// 智慧壓縮：只重新壓縮 PDF 內嵌的點陣圖片，文字、向量、連結、書籤完全保留
async function deflate(bytes) {
  const cs = new CompressionStream('deflate');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer());
}
// PNG 預測器（Predictor 10–15）還原
function unPredict(data, width, colors, bpc) {
  const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), rowLen = Math.ceil(width * colors * bpc / 8);
  const rows = Math.floor(data.length / (rowLen + 1)), out = new Uint8Array(rows * rowLen);
  let prev = new Uint8Array(rowLen);
  for (let y = 0; y < rows; y++) {
    const ft = data[y * (rowLen + 1)], src = data.subarray(y * (rowLen + 1) + 1, (y + 1) * (rowLen + 1)), cur = out.subarray(y * rowLen, (y + 1) * rowLen);
    for (let x = 0; x < rowLen; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = src[x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return out;
}

// 特殊格式（CMYK、Decode、Lab、特別色、非 8 位元、JPX…）：把單張圖片放進暫時的 PDF，交給 pdf.js 依照 PDF 規格正確轉色後再取回
async function renderImageWithPdfjs(PDFLib, srcCtx, obj, outW, outH) {
  const { PDFName } = PDFLib;
  const tmp = await PDFLib.PDFDocument.create();
  const copier = PDFLib.PDFObjectCopier.for(srcCtx, tmp.context);
  const img = copier.copy(obj);
  img.dict.delete(PDFName.of('SMask')); img.dict.delete(PDFName.of('Mask'));
  const ref = tmp.context.register(img);
  const W = outW, H = outH, page = tmp.addPage([W, H]);
  page.node.setXObject(PDFName.of('Im0'), ref);
  const content = tmp.context.stream(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`);
  page.node.set(PDFName.of('Contents'), tmp.context.register(content));
  const bytes = await tmp.save();
  const doc = await openPdfjs(new File([bytes], 'img.pdf', { type: 'application/pdf' }));
  try { const pg = await doc.getPage(1); const c = await renderPage(pg, 1); pg.cleanup(); return c; }
  finally { doc.close(); }
}

export async function smartCompress(PDFLib, srcBytes, level, onProgress = () => {}, signal) {
  const { PDFName, PDFRawStream, PDFArray, PDFNumber, PDFBool, PDFString, PDFHexString } = PDFLib;
  const doc = await PDFLib.PDFDocument.load(srcBytes, { updateMetadata: false });
  const ctx = doc.context;
  const N = n => PDFName.of(n);
  const look = v => (v ? ctx.lookup(v) : v);
  const num = v => { v = look(v); return v instanceof PDFNumber ? v.asNumber() : NaN; };
  const imgs = [], smasks = new Set();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.dict.get(N('Subtype')) !== N('Image')) continue;
    imgs.push([ref, obj]);
    const sm = obj.dict.get(N('SMask')); if (sm) smasks.add(String(sm));
    const mk = obj.dict.get(N('Mask')); if (mk && !(mk instanceof PDFArray)) smasks.add(String(mk));
  }
  // 取得未壓縮的原始像素資料（處理 ASCII85、Flate、PNG 預測器）
  const rawPixels = async (d, raw, filter) => {
    if (filter instanceof PDFArray) {
      const fs = filter.asArray().map(look);
      if (fs.length === 2 && fs[0] === N('ASCII85Decode')) { raw = ascii85(raw); filter = fs[1]; }
      else if (fs.length === 1) filter = fs[0];
      else return null;
    } else if (filter === N('ASCII85Decode')) return null;
    return { raw, filter };
  };
  let replaced = 0, skipped = 0, before = 0, after = 0, maxDone = 0;
  for (let i = 0; i < imgs.length; i++) {
    if (signal && signal.aborted) throw new DOMException('取消', 'AbortError');
    const [ref, obj] = imgs[i];
    onProgress((i + 1) / (imgs.length + 1));
    try {
      const d = obj.dict, origLen = obj.contents.length;
      const im = look(d.get(N('ImageMask')));
      if (im instanceof PDFBool && im.asBoolean && im.asBoolean()) { skipped++; continue; }
      const w = num(d.get(N('Width'))), hgt = num(d.get(N('Height'))), bpc = num(d.get(N('BitsPerComponent')));
      if (!(w > 0 && hgt > 0) || w * hgt < 40000) { skipped++; continue; } // 太小的圖片不值得處理
      const pr = await rawPixels(d, obj.contents, look(d.get(N('Filter'))));
      if (!pr) { skipped++; continue; }
      const { filter } = pr;
      const sc = Math.min(1, level.maxSide / Math.max(w, hgt));
      const nw = Math.max(1, Math.round(w * sc)), nh = Math.max(1, Math.round(hgt * sc));
      const isMask = smasks.has(String(ref));
      // 讀取 Flate 像素（含預測器）
      const flatePixels = async () => {
        let px = await inflate(pr.raw);
        const parms = look(d.get(N('DecodeParms')));
        const pred = parms && parms.get ? num(parms.get(N('Predictor'))) : NaN;
        if (pred >= 10) px = unPredict(px, num(parms.get(N('Columns'))) || w, num(parms.get(N('Colors'))) || 1, num(parms.get(N('BitsPerComponent'))) || bpc || 8);
        else if (pred === 2) return null;
        return px;
      };
      if (isMask) { // 透明遮罩：灰階、維持 Flate，只縮小解析度
        if (filter !== N('FlateDecode') || bpc !== 8 || d.get(N('Matte')) || d.get(N('Decode')) || sc >= 1) { skipped++; continue; }
        const px = await flatePixels(); if (!px || px.length < w * hgt) { skipped++; continue; }
        const id = new ImageData(w, hgt); for (let p = 0; p < w * hgt; p++) { const v = px[p]; id.data[p * 4] = id.data[p * 4 + 1] = id.data[p * 4 + 2] = v; id.data[p * 4 + 3] = 255; }
        const bm = await createImageBitmap(id), c = makeCanvas(nw, nh), g = c.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, nw, nh); bm.close?.();
        const o = g.getImageData(0, 0, nw, nh).data, gray = new Uint8Array(nw * nh); for (let p = 0; p < nw * nh; p++) gray[p] = o[p * 4];
        releaseCanvas(c);
        const z = await deflate(gray);
        if (z.length >= origLen * 0.95) { skipped++; continue; }
        ctx.assign(ref, ctx.stream(z, { Type: 'XObject', Subtype: 'Image', Width: nw, Height: nh, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' }));
        before += origLen; after += z.length; replaced++; continue;
      }
      // 色彩空間：RGB、灰階、CMYK、ICC、索引色
      let cs = look(d.get(N('ColorSpace'))), comps = 0, kind = '', palette = null;
      const baseOf = c => { c = look(c); if (c === N('DeviceRGB')) return 3; if (c === N('DeviceGray')) return 1; if (c === N('DeviceCMYK')) return 4; if (c instanceof PDFArray && look(c.get(0)) === N('ICCBased')) { const icc = look(c.get(1)); return icc && icc.dict ? num(icc.dict.get(N('N'))) : 0; } return 0; };
      if (cs instanceof PDFArray && look(cs.get(0)) === N('Indexed')) {
        const bc = baseOf(cs.get(1)), lut = look(cs.get(3));
        let bytes = null;
        if (lut instanceof PDFRawStream) bytes = lut.dict.get(N('Filter')) ? await inflate(lut.contents) : lut.contents;
        else if (lut instanceof PDFString || lut instanceof PDFHexString) bytes = lut.asBytes();
        kind = 'indexed'; comps = 1; palette = { bytes, bc: bytes && (bc === 1 || bc === 3) ? bc : 4 };
      } else { comps = baseOf(cs); kind = 'direct'; }
      if (!palette) palette = { bc: 0 };
      let bitmap;
      const viaPdfjs = async () => { const c = await renderImageWithPdfjs(PDFLib, ctx, obj, nw, nh); const bm = await createImageBitmap(c); releaseCanvas(c); return bm; };
      const exotic = !(comps === 1 || comps === 3) || d.get(N('Decode')) || (kind === 'indexed' && palette.bc === 4) || !(filter === N('DCTDecode') || filter === N('FlateDecode')) || (filter === N('FlateDecode') && kind === 'direct' && bpc !== 8);
      if (exotic) {
        if (filter === N('JBIG2Decode') || filter === N('CCITTFaxDecode')) { skipped++; continue; } // 黑白掃描已很精簡
        bitmap = await viaPdfjs();
      } else if (filter === N('DCTDecode')) {
        if (kind !== 'direct') { skipped++; continue; }
        const jpg = comps === 4 ? pr.raw : stripJpeg(pr.raw); // CMYK 保留 Adobe 標記，讓瀏覽器正確轉色
        bitmap = await createImageBitmap(new Blob([jpg], { type: 'image/jpeg' }), { imageOrientation: 'none' }).catch(() => createImageBitmap(new Blob([jpg], { type: 'image/jpeg' })));
      } else if (filter === N('FlateDecode')) {
        if (d.get(N('Decode'))) { skipped++; continue; }
        const px = await flatePixels(); if (!px) { skipped++; continue; }
        const id = new ImageData(w, hgt), o = id.data, n = w * hgt;
        if (kind === 'indexed') {
          if (![1, 2, 4, 8].includes(bpc)) { skipped++; continue; }
          const rowLen = Math.ceil(w * bpc / 8), { bytes, bc } = palette, mask = (1 << bpc) - 1;
          for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
            const bit = x * bpc, byte = px[y * rowLen + (bit >> 3)], idx = (byte >> (8 - bpc - (bit & 7))) & mask, q = (y * w + x) * 4, b = idx * bc;
            if (bc === 3) { o[q] = bytes[b]; o[q + 1] = bytes[b + 1]; o[q + 2] = bytes[b + 2]; }
            else if (bc === 1) { o[q] = o[q + 1] = o[q + 2] = bytes[b]; }
            else { const k = 1 - bytes[b + 3] / 255; o[q] = 255 * (1 - bytes[b] / 255) * k; o[q + 1] = 255 * (1 - bytes[b + 1] / 255) * k; o[q + 2] = 255 * (1 - bytes[b + 2] / 255) * k; }
            o[q + 3] = 255;
          }
        } else {
          if (bpc !== 8 || px.length < n * comps) { skipped++; continue; }
          for (let p = 0, q = 0; p < n; p++) {
            if (comps === 3) { o[q++] = px[p * 3]; o[q++] = px[p * 3 + 1]; o[q++] = px[p * 3 + 2]; }
            else if (comps === 1) { const g = px[p]; o[q++] = g; o[q++] = g; o[q++] = g; }
            else { const k = 1 - px[p * 4 + 3] / 255; o[q++] = 255 * (1 - px[p * 4] / 255) * k; o[q++] = 255 * (1 - px[p * 4 + 1] / 255) * k; o[q++] = 255 * (1 - px[p * 4 + 2] / 255) * k; }
            o[q++] = 255;
          }
        }
        bitmap = await createImageBitmap(id);
      } else { skipped++; continue; }
      const c = makeCanvas(nw, nh);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, nw, nh);
      g.imageSmoothingQuality = 'high';
      g.drawImage(bitmap, 0, 0, nw, nh);
      bitmap.close && bitmap.close();
      const blob = await canvasToBlob(c, 'image/jpeg', level.q);
      releaseCanvas(c);
      const jpg = new Uint8Array(await blob.arrayBuffer());
      if (jpg.length >= origLen * 0.92) { skipped++; continue; }
      const entries = { Type: 'XObject', Subtype: 'Image', Width: nw, Height: nh, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' };
      const sm = d.get(N('SMask')); if (sm) entries.SMask = sm;
      const mk = d.get(N('Mask')); if (mk && !(mk instanceof PDFArray)) entries.Mask = mk;
      const interp = d.get(N('Interpolate')); if (interp) entries.Interpolate = interp;
      ctx.assign(ref, ctx.stream(jpg, entries));
      before += origLen; after += jpg.length; replaced++; maxDone = Math.max(maxDone, nw, nh);
    } catch (e) { console.warn('略過一張圖片', e); skipped++; }
  }
  const out = await doc.save({ useObjectStreams: true });
  return { bytes: out, replaced, skipped, total: imgs.length, saved: before - after };
}

// 指定大小：由高畫質到低畫質的階梯，二分搜尋「放得進目標大小的最高畫質」
export const LADDER = [[3200, 0.9], [2800, 0.88], [2500, 0.86], [2200, 0.84], [2000, 0.82], [1800, 0.8], [1600, 0.77], [1400, 0.74], [1250, 0.7], [1100, 0.66], [950, 0.6], [800, 0.55], [650, 0.5]];
export async function compressToTarget(PDFLib, srcBytes, targetBytes, onProgress = () => {}, signal) {
  const cache = new Map();
  const tryStep = async i => {
    if (!cache.has(i)) cache.set(i, await smartCompress(PDFLib, srcBytes, { maxSide: LADDER[i][0], q: LADDER[i][1] }, () => {}, signal));
    return cache.get(i);
  };
  let lo = 0, hi = LADDER.length - 1, steps = 0;
  const worst = await tryStep(hi); onProgress(0.2);
  if (worst.bytes.length > targetBytes) return { ...worst, step: hi, fits: false };
  let best = hi;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, r = await tryStep(mid); steps++;
    onProgress(Math.min(0.95, 0.2 + steps * 0.17));
    if (r.bytes.length <= targetBytes) { best = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return { ...(await tryStep(best)), step: best, fits: true };
}

// 轉圖模式：每頁轉成 JPG 再組回 PDF（文字將無法搜尋與複製）
export async function rasterCompress(PDFLib, file, dpi, q, onProgress = () => {}, signal) {
  const src = await openPdfjs(file);
  try {
    const pdf = await PDFLib.PDFDocument.create();
    for (let i = 1; i <= src.numPages; i++) {
      if (signal && signal.aborted) throw new DOMException('取消', 'AbortError');
      const page = await src.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const c = await renderPage(page, dpi / 72);
      const blob = await canvasToBlob(c, 'image/jpeg', q);
      releaseCanvas(c); page.cleanup();
      const img = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const p = pdf.addPage([vp.width, vp.height]);
      p.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
      onProgress(i / src.numPages);
    }
    return await pdf.save({ useObjectStreams: true });
  } finally { src.close(); }
}

export function render(root, t) {
  const s = { mode: 'target', targetKB: 3900, allowRaster: false, rasterDpi: 110 };
  root.append(toolHeader(t, { extra: '優先只壓縮 PDF 內的照片，文字、向量圖形、超連結與可搜尋內容都會保留。適合學習歷程、備審資料與 Email 附件。' }));
  const targetIn = numberInput(s.targetKB, { min: 50, step: 50 }, v => { s.targetKB = v; });
  const targetBox = h('div', { class: 'hidden', style: { marginTop: '14px' } },
    h('div', { class: 'fields' }, field('目標大小（KB）', targetIn)),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      [[3900, '學習歷程・課程成果／多元表現（4MB）'], [1950, '課程諮詢紀錄（2MB）'], [15600, '備審自行上傳多元表現（16MB）']].map(([k, l]) => h('button', { type: 'button', class: 'btn small', onclick: () => { s.targetKB = k; targetIn.value = k; } }, l)),
      [1024, 5120, 10240].map(k => h('button', { type: 'button', class: 'btn small', onclick: () => { s.targetKB = k; targetIn.value = k; } }, k / 1024 + ' MB'))),
    h('p', { class: 'muted', style: { fontSize: '.82rem', margin: '8px 0 0' } }, '會自動找出「剛好放得進目標大小的最高畫質」。學習歷程上限 4MB，這裡預設 3,900 KB 留一點安全空間。'),
    checkbox('若智慧壓縮仍不夠小，允許使用「轉為圖片」模式', s.allowRaster, v => { s.allowRaster = v; }));
  const rasterWarn = h('div', { class: 'note warn hidden' }, '注意：「轉為圖片」會把每一頁變成照片：檔案可大幅縮小，但文字將無法搜尋、複製，超連結、書籤與表單功能也會消失。請確認用途再使用。');
  const sync = () => { targetBox.classList.toggle('hidden', s.mode !== 'target'); rasterWarn.classList.toggle('hidden', !(s.mode === 'raster' || (s.mode === 'target' && s.allowRaster))); };
  targetBox.querySelector('input[type=checkbox]').addEventListener('change', sync);
  root.append(h('div', { class: 'panel' }, h('h3', {}, '壓縮程度'),
    segmented([['target', '指定檔案大小（學習歷程）'], ['high', '高畫質'], ['standard', '標準壓縮'], ['max', '最大壓縮'], ['raster', '轉為圖片（極限）']], s.mode, v => { s.mode = v; sync(); }),
    targetBox, rasterWarn,
    h('p', { class: 'muted', style: { fontSize: '.85rem', marginTop: '10px' } }, '說明：純文字的 PDF 本身已很精簡，壓縮空間有限；含大量照片或掃描頁的 PDF 效果最明顯。')));
  sync();

  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '可一次選多份 PDF', defaultPattern: '{name}{n}', zipName: 'PDF壓縮.zip',
    filter: f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
    process: async (file, ctx) => {
      const PDFLib = await getPDFLib();
      const src = new Uint8Array(await file.arrayBuffer());
      const wrap = bytes => new Blob([bytes], { type: 'application/pdf' });
      const best = (a, b) => (a && a.size <= b.size ? a : b);
      if (s.mode === 'raster') {
        const out = wrap(await rasterCompress(PDFLib, file, s.rasterDpi, 0.65, ctx.progress, ctx.signal));
        ctx.note('已轉為圖片模式（文字無法搜尋）');
        return [{ name: ctx.outName('pdf'), blob: best(out, file) === file ? file : out }];
      }
      let result = null, info = null, note = '';
      const target = s.targetKB * 1024;
      try {
        if (s.mode === 'target') {
          if (file.size <= target) { ctx.note('原檔已經小於目標大小，不需要壓縮'); return [{ name: ctx.outName('pdf'), blob: file }]; }
          const r = await compressToTarget(PDFLib, src, target, p => ctx.progress(p * (s.allowRaster ? 0.6 : 1)), ctx.signal);
          result = wrap(r.bytes); info = r;
          const [side, q] = LADDER[r.step];
          note = r.total ? `重新壓縮 ${r.replaced}／${r.total} 張圖片：最長邊 ${side} px（A4 滿版約 ${Math.round(side / 11.69)} DPI）、品質 ${Math.round(q * 100)}%` : '此 PDF 沒有可壓縮的圖片';
          if (r.fits && r.step <= 4) note += '・畫質很好';
          else if (r.fits && r.step <= 8) note += '・畫質清楚，一般螢幕閱讀沒問題';
          else if (r.fits) note += '・為了符合大小畫質降低較多，建議放大檢查細節';
        } else {
          const r = await smartCompress(PDFLib, src, LEVELS[s.mode], p => ctx.progress(p), ctx.signal);
          result = wrap(r.bytes); info = { ...r, lv: s.mode };
          note = r.total ? `重新壓縮 ${r.replaced}／${r.total} 張內嵌圖片（${LEVELS[s.mode].label}）` : '此 PDF 沒有可壓縮的圖片';
        }
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        if (/encrypt/i.test(e.message)) throw new Error('檔案有密碼保護，請先解除密碼');
        throw new Error('此 PDF 結構特殊，無法進行智慧壓縮：' + e.message);
      }
      if (s.mode === 'target' && result.size > s.targetKB * 1024) {
        if (s.allowRaster) {
          for (const [dpi, q] of [[200, 0.8], [170, 0.75], [150, 0.7], [120, 0.62], [96, 0.55], [72, 0.45]]) {
            const b = wrap(await rasterCompress(PDFLib, file, dpi, q, p => ctx.progress(0.5 + p * 0.5), ctx.signal));
            if (b.size < result.size) { result = b; note = `已轉為圖片模式 ${dpi} DPI（文字無法搜尋）`; }
            if (b.size <= s.targetKB * 1024) break;
          }
        }
        if (result.size > s.targetKB * 1024) note += `・無法壓到 ${formatBytes(s.targetKB * 1024)}` + (s.allowRaster ? '' : '，可勾選「允許轉為圖片」再試');
      }
      if (result.size >= file.size) { result = file; note += '・壓縮後沒有變小，保留原檔'; }
      ctx.note(note);
      return [{ name: ctx.outName('pdf'), blob: result }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
