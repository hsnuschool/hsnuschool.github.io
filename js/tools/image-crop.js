// 圖片裁切、旋轉、翻轉（單張精修）＋ 批次旋轉翻轉
import { h, toolHeader, field, segmented, select, toast, saveAsFile, splitName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, canvasToBlob, IMAGE_ACCEPT, makeCanvas, releaseCanvas } from '../core/image.js';
import { createCropper, transformImage, rotateAny, maxInnerRect } from '../core/cropper.js';

const ASPECTS = [['free', '自由'], ['1', '1:1 正方形'], ['4/3', '4:3'], ['3/4', '3:4'], ['16/9', '16:9'], ['9/16', '9:16'], ['1.414', 'A4 橫'], ['0.707', 'A4 直']];
const parseAspect = v => (v === 'free' ? null : v.includes('/') ? (([a, b]) => a / b)(v.split('/').map(Number)) : Number(v));

export function render(root, t) {
  root.append(toolHeader(t, { extra: '單張圖片可自由裁切、旋轉、翻轉；多張圖片可一次批次旋轉或翻轉。' }));
  let base = null, view = null, file = null;
  const st = { rot: 0, fh: false, fv: false, aspect: 'free', format: 'keep', quality: 0.92, fine: 0, fill: 'crop', bg: '#ffffff' };
  const info = h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '');
  const cropper = createCropper({ onChange: r => { if (r) info.textContent = `裁切範圍：${r.w} × ${r.h} px`; } });
  const editorBox = h('div', { class: 'hidden' });
  function refresh() {
    if (!base) return;
    if (view && view !== base) view.close();
    let v = (st.rot || st.fh || st.fv) ? transformImage(base, st.rot, st.fh, st.fv) : base;
    if (st.fine) {
      const r = rotateAny(v, st.fine, st.fill === 'transparent' ? null : st.bg);
      if (v !== base) v.close();
      cropper.setImage(r);
      if (st.fill === 'crop' && !parseAspect(st.aspect)) cropper.setRect(maxInnerRect(v.width, v.height, st.fine, r.width, r.height));
      view = r; return;
    }
    view = v; cropper.setImage(view);
  }
  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { if (base) base.close(); base = await decodeImage(f); file = f; st.rot = 0; st.fh = st.fv = false; editorBox.classList.remove('hidden'); refresh(); }
    catch (err) { toast(err.message, 'err'); }
  } });

  // 任意角度微調
  let fineT;
  const fineOut = h('b', { style: { minWidth: '3.5em', display: 'inline-block', fontVariantNumeric: 'tabular-nums' } }, '0°');
  const fineRange = h('input', { type: 'range', min: -45, max: 45, step: 0.5, value: 0, style: { flex: 1, minWidth: '160px' }, oninput: e => setFine(parseFloat(e.target.value)) });
  const fineNum = h('input', { type: 'number', min: -180, max: 180, step: 0.5, value: 0, style: { width: '90px' }, onchange: e => setFine(parseFloat(e.target.value) || 0) });
  function setFine(v) {
    st.fine = Math.max(-180, Math.min(180, v)); fineOut.textContent = st.fine + '°'; fineNum.value = st.fine;
    if (Math.abs(st.fine) <= 45) fineRange.value = st.fine;
    clearTimeout(fineT); fineT = setTimeout(refresh, 120);
  }
  const fillSel = select([['crop', '自動裁掉空白角落'], ['white', '空白處補白色'], ['color', '空白處補自選顏色'], ['transparent', '空白處透明（存成 PNG）']], st.fill, v => { st.fill = v; bgIn.classList.toggle('hidden', v !== 'color'); st.bg = v === 'color' ? bgIn.value : '#ffffff'; if (v === 'transparent') st.format = 'png'; refresh(); });
  const bgIn = h('input', { type: 'color', value: '#ffffff', class: 'hidden', style: { width: '56px', height: '40px' }, oninput: e => { st.bg = e.target.value; refresh(); } });
  const fineBox = h('div', { class: 'note', style: { marginTop: '12px' } },
    h('div', { class: 'row' }, h('span', { style: { fontWeight: 600, color: 'var(--text)' } }, '任意角度'), fineRange, fineOut),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('span', {}, '精確角度'), fineNum, h('span', {}, '度（正數順時針）'),
      [-15, -5, -1, 1, 5, 15].map(d => h('button', { class: 'btn small', onclick: () => setFine(Math.round((st.fine + d) * 10) / 10) }, (d > 0 ? '+' : '') + d + '°')),
      h('button', { class: 'btn small', onclick: () => setFine(0) }, '歸零')),
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', {}, '旋轉後的空白角落'), fillSel, bgIn));

  editorBox.append(
    h('div', { class: 'tool-bar' },
      h('button', { class: 'btn small', onclick: () => { st.rot -= 90; refresh(); } }, '↺ 左轉 90°'),
      h('button', { class: 'btn small', onclick: () => { st.rot += 90; refresh(); } }, '↻ 右轉 90°'),
      h('button', { class: 'btn small', onclick: () => { st.fh = !st.fh; refresh(); } }, '⇆ 水平翻轉'),
      h('button', { class: 'btn small', onclick: () => { st.fv = !st.fv; refresh(); } }, '⇅ 垂直翻轉'),
      h('span', { style: { flex: 1 } }),
      h('label', { class: 'field', style: { minWidth: '150px' } }, select(ASPECTS, st.aspect, v => { st.aspect = v; cropper.setAspect(parseAspect(v)); }))),
    fineBox,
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
  const b = { op: 'r90', angle: 3 };
  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '多張圖片套用相同的旋轉或翻轉', zipName: '旋轉翻轉.zip', showSaving: false,
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (f, ctx) => {
      const img = await decodeImage(f);
      let out;
      if (b.op === 'any') out = rotateAny(img, b.angle, /png/i.test(f.type) ? null : '#ffffff');
      else { const map = { r90: [90, 0, 0], l90: [-90, 0, 0], r180: [180, 0, 0], fh: [0, 1, 0], fv: [0, 0, 1] }[b.op]; out = transformImage(img, map[0], !!map[1], !!map[2]); }
      img.close();
      const type = /png/i.test(f.type) ? 'image/png' : /webp/i.test(f.type) ? 'image/webp' : 'image/jpeg';
      let src = out.source;
      if (type === 'image/jpeg') { const c = makeCanvas(out.width, out.height), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(out.source, 0, 0); src = c; }
      const blob = await canvasToBlob(src, type, 0.92); out.close();
      return [{ name: ctx.outName({ 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg'), blob }];
    },
  });
  const anyBox = h('div', { class: 'row hidden', style: { marginTop: '10px' } }, h('span', {}, '每張旋轉'), h('input', { type: 'number', value: b.angle, step: 0.5, min: -180, max: 180, style: { width: '100px' }, oninput: e => { b.angle = parseFloat(e.target.value) || 0; } }), h('span', { class: 'muted' }, '度（正數順時針；空白角落補白色，PNG 為透明）'));
  root.append(h('div', { class: 'panel' }, h('h3', {}, '批次旋轉／翻轉'),
    segmented([['r90', '右轉 90°'], ['l90', '左轉 90°'], ['r180', '旋轉 180°'], ['fh', '水平翻轉'], ['fv', '垂直翻轉'], ['any', '自訂角度']], b.op, v => { b.op = v; anyBox.classList.toggle('hidden', v !== 'any'); }),
    anyBox,
    h('div', { style: { marginTop: '14px' } }, batch.el)));
}
