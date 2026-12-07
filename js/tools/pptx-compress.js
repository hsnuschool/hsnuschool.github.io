import { h, toolHeader, segmented, checkbox, formatBytes } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getJSZip } from '../core/loader.js';
import { makeCanvas, canvasToBlob, releaseCanvas } from '../core/image.js';
import { stripJpeg } from './exif-strip.js';

export const PPTX_LEVELS = {
  high: { maxSide: 2560, q: 0.85, label: '高畫質' },
  standard: { maxSide: 1920, q: 0.75, label: '標準壓縮' },
  max: { maxSide: 1280, q: 0.62, label: '最大壓縮' },
};
const VIDEO_EXT = /\.(mp4|m4v|mov|wmv|avi|mpg|mpeg|mkv|webm|mp3|wav|m4a|wma|aac)$/i;
const RASTER_EXT = /\.(jpe?g|png|bmp|tiff?)$/i;

function alphaUsed(bitmap) {
  const w = Math.min(bitmap.width, 512), hh = Math.min(bitmap.height, 512);
  const c = makeCanvas(w, hh);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh).data;
  releaseCanvas(c);
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// 壓縮 PPTX/PPSX/POTX 內嵌圖片，保持 Open XML 結構可被 PowerPoint 開啟及編輯
export async function compressPptx(file, level, { convertPng = true, signal, onProgress = () => {} } = {}) {
  const JSZip = await getJSZip();
  let zip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new Error('無法開啟：不是有效的 PPTX 檔（舊版 .ppt 請先用 PowerPoint 另存為 .pptx）'); }
  if (!zip.file('[Content_Types].xml') || !zip.file('ppt/presentation.xml')) throw new Error('這不是 PowerPoint 簡報檔（找不到 ppt/presentation.xml）');
  const media = Object.values(zip.files).filter(f => !f.dir && /^ppt\/media\//i.test(f.name));
  let mediaTotal = 0, videoTotal = 0;
  const sizes = new Map();
  for (const f of media) {
    const sz = f._data && f._data.uncompressedSize != null ? f._data.uncompressedSize : 0;
    sizes.set(f.name, sz); mediaTotal += sz;
    if (VIDEO_EXT.test(f.name)) videoTotal += sz;
  }
  const renames = new Map(); // 舊路徑 → 新路徑
  const existing = new Set(Object.keys(zip.files).map(n => n.toLowerCase()));
  let done = 0, changed = 0, saved = 0, skipped = 0;
  const images = media.filter(f => RASTER_EXT.test(f.name));
  for (const f of images) {
    if (signal && signal.aborted) throw new DOMException('取消', 'AbortError');
    onProgress(++done / (images.length + 2));
    try {
      const data = await f.async('uint8array');
      const isJpg = data[0] === 0xFF && data[1] === 0xD8;
      let bitmap;
      // PowerPoint 不套用 EXIF 方向，先移除 EXIF 以保持原始像素方向，避免圖片變形
      try { bitmap = await createImageBitmap(isJpg ? stripJpeg(data) : new Blob([data]), { imageOrientation: 'none' }); }
      catch { try { bitmap = await createImageBitmap(isJpg ? stripJpeg(data) : new Blob([data])); } catch { skipped++; continue; } }
      const { width: w, height: hh } = bitmap;
      if (w * hh < 160 * 160) { bitmap.close(); skipped++; continue; }
      const alpha = !isJpg && alphaUsed(bitmap);
      const sc = Math.min(1, level.maxSide / Math.max(w, hh));
      const nw = Math.max(1, Math.round(w * sc)), nh = Math.max(1, Math.round(hh * sc));
      const toJpeg = isJpg || (!alpha && convertPng);
      if (!toJpeg && sc === 1) { bitmap.close(); skipped++; continue; } // 透明 PNG 且不需縮小
      const c = makeCanvas(nw, nh);
      const g = c.getContext('2d');
      if (toJpeg) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, nw, nh); }
      g.imageSmoothingQuality = 'high';
      g.drawImage(bitmap, 0, 0, nw, nh);
      bitmap.close();
      const blob = await canvasToBlob(c, toJpeg ? 'image/jpeg' : 'image/png', level.q);
      releaseCanvas(c);
      if (blob.size >= data.length * 0.95) { skipped++; continue; }
      const out = new Uint8Array(await blob.arrayBuffer());
      if (toJpeg && !isJpg) {
        // PNG／BMP／TIFF 轉 JPG：需更新檔名與所有關聯
        const base = f.name.replace(/\.[^.]+$/, '');
        let target = base + '.jpg', k = 1;
        while (existing.has(target.toLowerCase())) target = `${base}_${k++}.jpg`;
        existing.add(target.toLowerCase());
        zip.remove(f.name);
        zip.file(target, out, { compression: 'STORE' });
        renames.set(f.name, target);
      } else {
        zip.file(f.name, out, { compression: 'STORE' });
      }
      saved += data.length - out.length; changed++;
    } catch (e) { console.warn('略過', f.name, e); skipped++; }
  }
  if (renames.size) {
    // 更新所有 .rels 內的 Target
    const rels = Object.keys(zip.files).filter(n => /\.rels$/i.test(n));
    for (const r of rels) {
      let xml = await zip.file(r).async('string');
      let touched = false;
      for (const [from, to] of renames) {
        const oldName = from.split('/').pop(), newName = to.split('/').pop();
        const re = new RegExp('(Target="[^"]*media/)' + escapeRe(oldName) + '"', 'g');
        if (re.test(xml)) { xml = xml.replace(re, '$1' + newName + '"'); touched = true; }
      }
      if (touched) zip.file(r, xml);
    }
    // 內容類型：確保有 jpg 預設，並更新個別覆寫
    let ct = await zip.file('[Content_Types].xml').async('string');
    if (!/<Default[^>]+Extension="jpg"/i.test(ct)) ct = ct.replace(/<Types([^>]*)>/, '<Types$1><Default Extension="jpg" ContentType="image/jpeg"/>');
    for (const [from, to] of renames) {
      const re = new RegExp('<Override[^>]+PartName="/' + escapeRe(from) + '"[^>]*/>', 'gi');
      ct = ct.replace(re, `<Override PartName="/${to}" ContentType="image/jpeg"/>`);
    }
    zip.file('[Content_Types].xml', ct);
  }
  onProgress((images.length + 1) / (images.length + 2));
  const blob = await zip.generateAsync({
    type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 },
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
  onProgress(1);
  return { blob, changed, skipped, images: images.length, renamed: renames.size, videoRatio: mediaTotal ? videoTotal / file.size : 0, videoTotal };
}

export function render(root, t) {
  const s = { level: 'standard', convertPng: true };
  root.append(toolHeader(t, { extra: '壓縮簡報中的圖片，讓 PPTX 變小但仍是可以用 PowerPoint、Keynote、Google 簡報開啟與編輯的 PPTX。文字、版面、動畫、轉場與超連結都不會被更動。' }));
  root.append(h('div', { class: 'panel' }, h('h3', {}, '壓縮程度'),
    segmented([['high', '高畫質（投影最清楚）'], ['standard', '標準壓縮（建議）'], ['max', '最大壓縮（上傳、寄信）']], s.level, v => { s.level = v; }),
    h('div', { style: { marginTop: '10px' } }, checkbox('不透明的 PNG 截圖轉為 JPG（壓縮效果更好）', s.convertPng, v => { s.convertPng = v; })),
    h('ul', { class: 'muted', style: { fontSize: '.88rem', margin: '10px 0 0', paddingLeft: '1.2em' } },
      h('li', {}, '只處理內嵌點陣圖片；透明背景的 PNG 會保留透明度。'),
      h('li', {}, '不會轉成 PDF、不會刪除任何投影片或內容；壓縮後沒變小的圖片會保留原檔。'),
      h('li', {}, '影片與音訊不會被壓縮；以影片為主的簡報效果有限。'),
      h('li', {}, '支援 .pptx、.ppsx、.potx。舊版 .ppt 請先用 PowerPoint 另存為 .pptx。'))));

  const batch = createBatch({
    accept: '.pptx,.ppsx,.potx,application/vnd.openxmlformats-officedocument.presentationml.presentation', hint: '可一次選多份簡報',
    defaultPattern: '{name}_壓縮', zipName: '簡報壓縮.zip', warnBytes: 600 * 1024 * 1024,
    filter: f => /\.(pptx|ppsx|potx)$/i.test(f.name),
    process: async (file, ctx) => {
      const ext = file.name.split('.').pop().toLowerCase();
      const r = await compressPptx(file, PPTX_LEVELS[s.level], { convertPng: s.convertPng, signal: ctx.signal, onProgress: ctx.progress });
      let note = `壓縮了 ${r.changed}／${r.images} 張圖片`;
      if (r.renamed) note += `（${r.renamed} 張 PNG 轉 JPG）`;
      if (r.videoRatio > 0.4) note += `・注意：此簡報約 ${Math.round(r.videoRatio * 100)}% 是影音（${formatBytes(r.videoTotal)}），影音不會被壓縮，效果有限`;
      let blob = r.blob;
      if (blob.size >= file.size) { blob = file; note += '・壓縮後沒有變小，保留原檔'; }
      ctx.note(note);
      return [{ name: ctx.outName(ext), blob }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
