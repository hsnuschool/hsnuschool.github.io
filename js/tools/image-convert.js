import { h, toolHeader, field, segmented, rangeInput, checkbox } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, drawToCanvas, canvasToBlob, releaseCanvas, MIME, IMAGE_ACCEPT, supportsWebpEncode, isHeic } from '../core/image.js';

export function render(root, t) {
  const preset = t.preset || {};
  const s = { format: preset.format || 'jpg', quality: 0.92, bg: '#ffffff' };
  const heicOnly = !!preset.heicOnly;

  root.append(toolHeader(t, { extra: heicOnly
    ? 'iPhone 拍的 HEIC／HEIF 照片批次轉成 JPG 或 PNG，電腦、學校系統都能開啟。'
    : 'JPG、PNG、WebP、HEIC 互相轉換，可一次處理多張。' }));

  if (heicOnly) {
    root.append(h('div', { class: 'note' }, '小提示：iPhone／Mac 的 Safari 可直接在本機解碼 HEIC；Windows、Android 的 Chrome 首次使用時會從公開 CDN 下載解碼程式（約 2.7 MB），你的照片仍只在本機轉換。'));
  }

  const formats = [['jpg', 'JPG'], ['png', 'PNG']];
  if (!heicOnly && supportsWebpEncode()) formats.push(['webp', 'WebP']);
  const qualityRow = h('label', { class: 'field' }, h('span', {}, '畫質'), rangeInput(s.quality, 0.5, 1, 0.01, v => { s.quality = v; }, v => Math.round(v * 100) + '%'));
  const bgRow = field('透明區域填色（JPG 不支援透明）', h('input', { type: 'color', value: s.bg, oninput: e => { s.bg = e.target.value; } }));
  const sync = () => { qualityRow.classList.toggle('hidden', s.format === 'png'); bgRow.classList.toggle('hidden', s.format !== 'jpg'); };

  root.append(h('div', { class: 'panel' },
    h('h3', {}, '輸出設定'),
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, h('span', {}, '轉換成'), segmented(formats, s.format, v => { s.format = v; sync(); })),
      qualityRow, bgRow),
    h('p', { class: 'muted', style: { marginTop: '10px', fontSize: '.85rem' } }, '轉換後的圖片不含 GPS 定位等 EXIF 資訊，照片方向會自動轉正。')));
  sync();

  const batch = createBatch({
    accept: heicOnly ? '.heic,.heif,.HEIC,.HEIF,image/heic,image/heif' : IMAGE_ACCEPT,
    hint: heicOnly ? '支援 .heic、.heif，可一次選多張或整個資料夾' : '支援 JPG、PNG、WebP、HEIC、GIF（取第一格）、BMP',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name),
    zipName: heicOnly ? 'HEIC轉檔.zip' : '圖片轉檔.zip',
    process: async (file, ctx) => {
      if (heicOnly && !(await isHeic(file))) ctx.note('這個檔案不是 HEIC，仍會照常轉換');
      const img = await decodeImage(file);
      ctx.progress(0.4);
      const type = MIME[s.format];
      const c = drawToCanvas(img, img.width, img.height, { background: s.format === 'jpg' ? s.bg : null });
      img.close();
      const blob = await canvasToBlob(c, type, s.format === 'png' ? undefined : s.quality);
      ctx.note(`${c.width} × ${c.height} px`);
      releaseCanvas(c);
      return [{ name: ctx.outName(s.format), blob }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
