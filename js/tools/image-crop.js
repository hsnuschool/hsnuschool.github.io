// 圖片裁切、旋轉、翻轉（單張精修）＋ 批次旋轉翻轉
import { h, toolHeader, field, segmented, select, toast, saveAsFile, splitName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, canvasToBlob, IMAGE_ACCEPT, makeCanvas, releaseCanvas } from '../core/image.js';
import { createCropper, transformImage } from '../core/cropper.js';

const ASPECTS = [['free', '自由'], ['1', '1:1 正方形'], ['4/3', '4:3'], ['3/4', '3:4'], ['16/9', '16:9'], ['9/16', '9:16'], ['1.414', 'A4 橫'], ['0.707', 'A4 直']];
const parseAspect = v => (v === 'free' ? null : v.includes('/') ? (([a, b]) => a / b)(v.split('/').map(Number)) : Number(v));

export function render(root, t) {
  root.append(toolHeader(t, { extra: '單張圖片可自由裁切、旋轉、翻轉；多張圖片可一次批次旋轉或翻轉。' }));
  let base = null, view = null, file = null;
  const st = { rot: 0, fh: false, fv: false, aspect: 'free', format: 'keep', quality: 0.92 };
  const info = h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '');
  const cropper = createCropper({ onChange: r => { if (r) info.textContent = `裁切範圍：${r.w} × ${r.h} px`; } });
  const editorBox = h('div', { class: 'hidden' });
  function refresh() {
    if (!base) return;
    if (view && view !== base) view.close();
    view = (st.rot || st.fh || st.fv) ? transformImage(base, st.rot, st.fh, st.fv) : base;
    cropper.setImage(view);
  }
  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { if (base) base.close(); base = await decodeImage(f); file = f; st.rot = 0; st.fh = st.fv = false; editorBox.classList.remove('hidden'); refresh(); }
    catch (err) { toast(err.message, 'err'); }
  } });

  editorBox.append(
    h('div', { class: 'tool-bar' },
      h('button', { class: 'btn small', onclick: () => { st.rot -= 90; refresh(); } }, '↺ 左轉 90°'),
      h('button', { class: 'btn small', onclick: () => { st.rot += 90; refresh(); } }, '↻ 右轉 90°'),
      h('button', { class: 'btn small', onclick: () => { st.fh = !st.fh; refresh(); } }, '⇆ 水平翻轉'),
      h('button', { class: 'btn small', onclick: () => { st.fv = !st.fv; refresh(); } }, '⇅ 垂直翻轉'),
      h('span', { style: { flex: 1 } }),
      h('label', { class: 'field', style: { minWidth: '150px' } }, select(ASPECTS, st.aspect, v => { st.aspect = v; cropper.setAspect(parseAspect(v)); }))),
    h('div', { style: { margin: '12px 0 6px' } }, cropper.el), info,
    h('div', { class: 'fields', style: { marginTop: '12px' } },
      field('輸出格式', select([['keep', '與原圖相同'], ['jpg', 'JPG'], ['png', 'PNG']], st.format, v => { st.format = v; }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary big', onclick: async () => {
        const r = cropper.getRect(); if (!r) return;
        const c = makeCanvas(r.w, r.h), g = c.getContext('2d');
        const type = st.format === 'png' ? 'image/png' : st.format === 'jpg' ? 'image/jpeg' : /png/i.test(file.type) ? 'image/png' : /webp/i.test(file.type) ? 'image/webp' : 'image/jpeg';
        if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, r.w, r.h); }
        g.drawImage(view.source, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        const blob = await canvasToBlob(c, type, st.quality); releaseCanvas(c);
        await saveAsFile(blob, `${splitName(file.name)[0]}_裁切.${{ 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg'}`);
      } }, '儲存裁切結果…'),
      h('button', { class: 'btn', onclick: () => pick.click() }, '換一張圖片')));

  root.append(
    h('div', { class: 'panel' }, h('h3', {}, '單張裁切與旋轉'),
      h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇一張圖片'), h('small', {}, '支援 JPG、PNG、WebP、HEIC'), pick),
      h('div', { style: { marginTop: '14px' } }, editorBox),
      h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '在圖片上拖曳可移動裁切框，拉四個角調整大小；在框外拖曳可重新框選。')));

  // 批次旋轉／翻轉
  const b = { op: 'r90' };
  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '多張圖片套用相同的旋轉或翻轉', zipName: '旋轉翻轉.zip', showSaving: false,
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (f, ctx) => {
      const img = await decodeImage(f);
      const map = { r90: [90, 0, 0], l90: [-90, 0, 0], r180: [180, 0, 0], fh: [0, 1, 0], fv: [0, 0, 1] }[b.op];
      const out = transformImage(img, map[0], !!map[1], !!map[2]); img.close();
      const type = /png/i.test(f.type) ? 'image/png' : /webp/i.test(f.type) ? 'image/webp' : 'image/jpeg';
      let src = out.source;
      if (type === 'image/jpeg') { const c = makeCanvas(out.width, out.height), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(out.source, 0, 0); src = c; }
      const blob = await canvasToBlob(src, type, 0.92); out.close();
      return [{ name: ctx.outName({ 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg'), blob }];
    },
  });
  root.append(h('div', { class: 'panel' }, h('h3', {}, '批次旋轉／翻轉'),
    segmented([['r90', '右轉 90°'], ['l90', '左轉 90°'], ['r180', '旋轉 180°'], ['fh', '水平翻轉'], ['fv', '垂直翻轉']], b.op, v => { b.op = v; }),
    h('div', { style: { marginTop: '14px' } }, batch.el)));
}
