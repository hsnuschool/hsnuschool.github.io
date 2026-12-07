import { h, toolHeader, field, segmented, rangeInput, numberInput, select, formatBytes } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, drawToCanvas, canvasToBlob, releaseCanvas, encodeToTarget, IMAGE_ACCEPT, supportsWebpEncode, fitSize, makeCanvas } from '../core/image.js';

export function hasAlpha(img) {
  const c = makeCanvas(Math.min(img.width, 256), Math.min(img.height, 256));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img.source, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  releaseCanvas(c);
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

export function render(root, t) {
  const s = { mode: 'quality', quality: 0.75, targetKB: 500, maxSide: 0, format: 'auto' };
  root.append(toolHeader(t, { extra: '降低圖片檔案大小，適合上傳學校系統、學習歷程或 Email。可設定品質，或直接指定要壓到多少 KB。' }));

  const qualityBox = h('div', { class: 'field' }, h('span', {}, '畫質（越低檔案越小）'), rangeInput(s.quality, 0.3, 0.95, 0.01, v => { s.quality = v; }, v => Math.round(v * 100) + '%'));
  const targetInput = numberInput(s.targetKB, { min: 10, step: 10 }, v => { s.targetKB = v; });
  const targetBox = h('div', { class: 'field hidden' }, h('span', {}, '目標大小（KB）'), targetInput,
    h('div', { class: 'row', style: { marginTop: '6px' } }, [100, 200, 500, 1024, 2048].map(k => h('button', { type: 'button', class: 'btn small', onclick: () => { s.targetKB = k; targetInput.value = k; } }, k >= 1024 ? k / 1024 + ' MB' : k + ' KB'))));
  const formats = [['auto', '自動（PNG 有透明才保留 PNG）'], ['jpg', '一律 JPG']];
  if (supportsWebpEncode()) formats.push(['webp', '一律 WebP（更小，部分舊系統不支援）']);

  root.append(h('div', { class: 'panel' },
    h('h3', {}, '壓縮方式'),
    segmented([['quality', '調整畫質'], ['target', '指定檔案大小']], s.mode, v => { s.mode = v; qualityBox.classList.toggle('hidden', v !== 'quality'); targetBox.classList.toggle('hidden', v !== 'target'); }),
    h('div', { class: 'fields', style: { marginTop: '14px' } }, qualityBox, targetBox,
      field('最長邊不超過（像素，0 = 不限）', numberInput(s.maxSide, { min: 0, step: 100 }, v => { s.maxSide = v || 0; }), { hint: '手機照片常見 4000 px，上傳用 1920 px 通常就很清楚' }),
      field('輸出格式', select(formats, s.format, v => { s.format = v; }))),
    h('p', { class: 'muted', style: { marginTop: '10px', fontSize: '.85rem' } }, '若壓縮後反而變大，會保留原始檔案大小的版本。壓縮後的圖片不含 GPS 等 EXIF 資訊。')));

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '支援 JPG、PNG、WebP、HEIC', defaultPattern: '{name}{n}', zipName: '圖片壓縮.zip',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (file, ctx) => {
      const img = await decodeImage(file);
      try {
        const alpha = s.format === 'auto' && /png|webp|gif/i.test(file.type) ? hasAlpha(img) : false;
        let type = s.format === 'webp' ? 'image/webp' : 'image/jpeg';
        if (alpha) type = 'image/png';
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type];
        ctx.progress(0.2);
        if (s.mode === 'target' && type !== 'image/png') {
          const target = s.targetKB * 1024;
          if (file.size <= target && /jpe?g$/i.test(file.name) && !s.maxSide) {
            ctx.note('原檔已小於目標大小，保留原檔');
            return [{ name: ctx.outName(ext), blob: file }];
          }
          const r = await encodeToTarget(img, { targetBytes: target, type, maxSide: s.maxSide, signal: ctx.signal });
          ctx.note(`${r.width} × ${r.height} px` + (r.reached ? '' : `・無法壓到 ${formatBytes(target)}，已盡量縮小`));
          return [{ name: ctx.outName(ext), blob: r.blob }];
        }
        let [w, hh] = [img.width, img.height];
        if (s.maxSide && Math.max(w, hh) > s.maxSide) [w, hh] = fitSize(w, hh, s.maxSide, s.maxSide);
        const c = drawToCanvas(img, w, hh, { background: type === 'image/jpeg' ? '#ffffff' : null });
        let blob = await canvasToBlob(c, type, s.quality);
        releaseCanvas(c);
        if (alpha && s.mode === 'target') ctx.note('含透明背景，保留 PNG，只能透過縮小尺寸降低大小');
        else ctx.note(`${w} × ${hh} px`);
        const sameFormat = (type === 'image/jpeg' && /jpe?g$/i.test(file.type)) || type === file.type;
        if (blob.size >= file.size && sameFormat && w === img.width) { blob = file; ctx.note('原檔已經很精簡，保留原檔'); }
        return [{ name: ctx.outName(ext), blob }];
      } finally { img.close(); }
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
