import { h, toolHeader, field, segmented, numberInput, select } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT, fitSize } from '../core/image.js';

export function render(root, t) {
  const s = { mode: 'fit', percent: 50, w: 1920, h: 1080, fit: 'cover', bg: '#ffffff', quality: 0.9, noUpscale: true };
  root.append(toolHeader(t, { extra: '批次調整圖片尺寸：依百分比、限制在指定範圍內等比例縮放，或輸出固定尺寸。' }));

  const percentBox = h('div', { class: 'fields' }, field('縮放比例（%）', numberInput(s.percent, { min: 1, max: 400 }, v => { s.percent = v; })));
  const sizeBox = h('div', { class: 'fields hidden' },
    field('寬度（px）', numberInput(s.w, { min: 1 }, v => { s.w = v; })),
    field('高度（px）', numberInput(s.h, { min: 1 }, v => { s.h = v; })),
    h('label', { class: 'field' }, h('span', {}, '不放大較小的圖片'), select([['1', '是'], ['0', '否']], '1', v => { s.noUpscale = v === '1'; })));
  const fitBox = h('div', { class: 'fields hidden', style: { marginTop: '12px' } },
    field('比例不同時', select([['cover', '裁切填滿（不變形）'], ['contain', '完整顯示，空白處補色'], ['stretch', '拉伸（可能變形）']], s.fit, v => { s.fit = v; })),
    field('補色', h('input', { type: 'color', value: s.bg, oninput: e => { s.bg = e.target.value; } })));
  const presets = h('div', { class: 'row hidden', style: { marginTop: '10px' } },
    [[1920, 1080, 'Full HD'], [1280, 720, 'HD'], [1080, 1080, 'IG 方形'], [1080, 1350, 'IG 直式'], [3508, 2480, 'A4 橫 300dpi']].map(([w, hh, n]) =>
      h('button', { type: 'button', class: 'btn small', onclick: () => { s.w = w; s.h = hh; sizeBox.querySelectorAll('input')[0].value = w; sizeBox.querySelectorAll('input')[1].value = hh; } }, `${n} ${w}×${hh}`)));
  const sync = () => {
    percentBox.classList.toggle('hidden', s.mode !== 'percent');
    sizeBox.classList.toggle('hidden', s.mode === 'percent');
    presets.classList.toggle('hidden', s.mode === 'percent');
    fitBox.classList.toggle('hidden', s.mode !== 'exact');
  };
  root.append(h('div', { class: 'panel' },
    h('h3', {}, '調整方式'),
    segmented([['fit', '等比例縮放到範圍內'], ['exact', '固定尺寸'], ['percent', '百分比']], s.mode, v => { s.mode = v; sync(); }),
    h('div', { style: { marginTop: '14px' } }, percentBox, sizeBox, presets, fitBox)));
  sync();

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '支援 JPG、PNG、WebP、HEIC', defaultPattern: '{name}_resize', zipName: '圖片尺寸調整.zip', showSaving: false,
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (file, ctx) => {
      const img = await decodeImage(file);
      try {
        let W, H, dx = 0, dy = 0, dw, dh;
        if (s.mode === 'percent') { W = img.width * s.percent / 100; H = img.height * s.percent / 100; }
        else if (s.mode === 'fit') {
          [W, H] = fitSize(img.width, img.height, s.w, s.h);
          if (s.noUpscale && W > img.width) { W = img.width; H = img.height; }
        } else { W = s.w; H = s.h; }
        W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H));
        dw = W; dh = H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (s.mode === 'exact' && s.fit === 'cover') {
          const sc = Math.max(W / img.width, H / img.height);
          sw = W / sc; sh = H / sc; sx = (img.width - sw) / 2; sy = (img.height - sh) / 2;
        } else if (s.mode === 'exact' && s.fit === 'contain') {
          const sc = Math.min(W / img.width, H / img.height);
          dw = img.width * sc; dh = img.height * sc; dx = (W - dw) / 2; dy = (H - dh) / 2;
        }
        const isPng = /png/i.test(file.type), isWebp = /webp/i.test(file.type);
        const type = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
        const c = makeCanvas(W, H);
        const g = c.getContext('2d');
        if (type === 'image/jpeg' || (s.mode === 'exact' && s.fit === 'contain')) { g.fillStyle = s.mode === 'exact' && s.fit === 'contain' ? s.bg : '#fff'; g.fillRect(0, 0, W, H); }
        g.imageSmoothingQuality = 'high';
        g.drawImage(img.source, sx, sy, sw, sh, dx, dy, dw, dh);
        const blob = await canvasToBlob(c, type, s.quality);
        releaseCanvas(c);
        ctx.note(`${img.width}×${img.height} → ${W}×${H} px`);
        return [{ name: ctx.outName(type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'), blob }];
      } finally { img.close(); }
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
