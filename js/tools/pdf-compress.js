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
export async function smartCompress(PDFLib, srcBytes, level, onProgress = () => {}, signal) {
  const { PDFName, PDFRawStream, PDFArray, PDFNumber, PDFBool } = PDFLib;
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
  let replaced = 0, skipped = 0, before = 0, after = 0;
  for (let i = 0; i < imgs.length; i++) {
    if (signal && signal.aborted) throw new DOMException('取消', 'AbortError');
    const [ref, obj] = imgs[i];
    onProgress((i + 1) / (imgs.length + 1));
    try {
      if (smasks.has(String(ref))) { skipped++; continue; }
      const d = obj.dict;
      const im = look(d.get(N('ImageMask')));
      if (im instanceof PDFBool && im.asBoolean && im.asBoolean()) { skipped++; continue; }
      let filter = look(d.get(N('Filter')));
      let raw = obj.contents;
      if (filter instanceof PDFArray) {
        const fs = filter.asArray().map(look);
        if (fs.length === 2 && fs[0] === N('ASCII85Decode')) { raw = ascii85(raw); filter = fs[1]; }
        else if (fs.length === 1) filter = fs[0];
        else { skipped++; continue; }
      } else if (filter === N('ASCII85Decode')) { skipped++; continue; }
      const w = num(d.get(N('Width'))), hgt = num(d.get(N('Height')));
      if (!(w > 0 && hgt > 0) || w * hgt < 40000) { skipped++; continue; } // 太小的圖片不值得處理
      let cs = look(d.get(N('ColorSpace')));
      let comps = 0;
      if (cs === N('DeviceRGB')) comps = 3;
      else if (cs === N('DeviceGray')) comps = 1;
      else if (cs instanceof PDFArray && look(cs.get(0)) === N('ICCBased')) {
        const icc = look(cs.get(1));
        comps = icc && icc.dict ? num(icc.dict.get(N('N'))) : 0;
      }
      if (comps !== 1 && comps !== 3) { skipped++; continue; } // CMYK、索引色等保留原樣
      const origLen = obj.contents.length;
      let bitmap;
      if (filter === N('DCTDecode')) {
        if (d.get(N('Decode'))) { skipped++; continue; }
        bitmap = await createImageBitmap(stripJpeg(raw), { imageOrientation: 'none' }).catch(() => createImageBitmap(stripJpeg(raw))); // PDF 不套用 EXIF 方向
      } else if (filter === N('FlateDecode')) {
        const parms = look(d.get(N('DecodeParms')));
        if (parms && parms.get && num(parms.get(N('Predictor'))) > 1) { skipped++; continue; }
        if (num(d.get(N('BitsPerComponent'))) !== 8) { skipped++; continue; }
        const px = await inflate(raw);
        if (px.length < w * hgt * comps) { skipped++; continue; }
        const id = new ImageData(w, hgt);
        const o = id.data;
        for (let p = 0, q = 0; p < w * hgt; p++) {
          if (comps === 3) { o[q++] = px[p * 3]; o[q++] = px[p * 3 + 1]; o[q++] = px[p * 3 + 2]; }
          else { const g = px[p]; o[q++] = g; o[q++] = g; o[q++] = g; }
          o[q++] = 255;
        }
        bitmap = await createImageBitmap(id);
      } else { skipped++; continue; }
      const sc = Math.min(1, level.maxSide / Math.max(w, hgt));
      const nw = Math.max(1, Math.round(w * sc)), nh = Math.max(1, Math.round(hgt * sc));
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
      const interp = d.get(N('Interpolate')); if (interp) entries.Interpolate = interp;
      ctx.assign(ref, ctx.stream(jpg, entries));
      before += origLen; after += jpg.length; replaced++;
    } catch (e) { console.warn('略過一張圖片', e); skipped++; }
  }
  const out = await doc.save({ useObjectStreams: true });
  return { bytes: out, replaced, skipped, total: imgs.length, saved: before - after };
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
  const s = { mode: 'standard', targetKB: 2048, allowRaster: false, rasterDpi: 110 };
  root.append(toolHeader(t, { extra: '優先只壓縮 PDF 內的照片，文字、向量圖形、超連結與可搜尋內容都會保留。適合學習歷程、備審資料與 Email 附件。' }));
  const targetIn = numberInput(s.targetKB, { min: 50, step: 50 }, v => { s.targetKB = v; });
  const targetBox = h('div', { class: 'hidden', style: { marginTop: '14px' } },
    h('div', { class: 'fields' }, field('目標大小（KB）', targetIn)),
    h('div', { class: 'row', style: { marginTop: '8px' } }, [500, 1024, 2048, 4096, 5120, 10240].map(k => h('button', { type: 'button', class: 'btn small', onclick: () => { s.targetKB = k; targetIn.value = k; } }, k >= 1024 ? k / 1024 + ' MB' : k + ' KB'))),
    checkbox('若智慧壓縮仍不夠小，允許使用「轉為圖片」模式', s.allowRaster, v => { s.allowRaster = v; }));
  const rasterWarn = h('div', { class: 'note warn hidden' }, '注意：「轉為圖片」會把每一頁變成照片：檔案可大幅縮小，但文字將無法搜尋、複製，超連結、書籤與表單功能也會消失。請確認用途再使用。');
  const sync = () => { targetBox.classList.toggle('hidden', s.mode !== 'target'); rasterWarn.classList.toggle('hidden', !(s.mode === 'raster' || (s.mode === 'target' && s.allowRaster))); };
  targetBox.querySelector('input[type=checkbox]').addEventListener('change', sync);
  root.append(h('div', { class: 'panel' }, h('h3', {}, '壓縮程度'),
    segmented([['high', '高畫質'], ['standard', '標準壓縮'], ['max', '最大壓縮'], ['target', '指定檔案大小'], ['raster', '轉為圖片（極限）']], s.mode, v => { s.mode = v; sync(); }),
    targetBox, rasterWarn,
    h('p', { class: 'muted', style: { fontSize: '.85rem', marginTop: '10px' } }, '說明：純文字的 PDF 本身已很精簡，壓縮空間有限；含大量照片或掃描頁的 PDF 效果最明顯。')));
  sync();

  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '可一次選多份 PDF', defaultPattern: '{name}_壓縮', zipName: 'PDF壓縮.zip',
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
      const levels = s.mode === 'target' ? ['high', 'standard', 'max'] : [s.mode];
      let result = null, info = null;
      try {
        for (const lv of levels) {
          const r = await smartCompress(PDFLib, src, LEVELS[lv], p => ctx.progress(p * (s.mode === 'target' ? 0.5 : 1)), ctx.signal);
          const b = wrap(r.bytes);
          if (!result || b.size < result.size) { result = b; info = { ...r, lv }; }
          if (s.mode !== 'target' || b.size <= s.targetKB * 1024) break;
        }
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        if (/encrypt/i.test(e.message)) throw new Error('檔案有密碼保護，請先解除密碼');
        throw new Error('此 PDF 結構特殊，無法進行智慧壓縮：' + e.message);
      }
      let note = info.total ? `重新壓縮 ${info.replaced}／${info.total} 張內嵌圖片（${LEVELS[info.lv].label}）` : '此 PDF 沒有可壓縮的圖片';
      if (s.mode === 'target' && result.size > s.targetKB * 1024) {
        if (s.allowRaster) {
          for (const [dpi, q] of [[150, 0.7], [120, 0.6], [96, 0.5], [72, 0.45]]) {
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
