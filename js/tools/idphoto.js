// 證件照：裁切成一吋／兩吋，輸出單張或排版列印（4×6 相紙、A4）
import { h, toolHeader, field, select, numberInput, checkbox, toast, saveAsFile, formatBytes } from '../core/ui.js';
import { decodeImage, canvasToBlob, IMAGE_ACCEPT, makeCanvas, releaseCanvas, encodeToTarget } from '../core/image.js';
import { createCropper, transformImage } from '../core/cropper.js';

export const SIZES = {
  two: { w: 35, h: 45, label: '2 吋（3.5 × 4.5 cm）・身分證、護照、健保卡' },
  one: { w: 28, h: 35, label: '1 吋（2.8 × 3.5 cm）・履歷、報名表' },
  custom: { w: 35, h: 45, label: '自訂尺寸' },
};
export const SHEETS = { '4x6': { w: 152, h: 102, label: '4×6 相紙（10.2 × 15.2 cm）' }, a4: { w: 210, h: 297, label: 'A4 紙' } };
const DPI = 300, mm2px = mm => Math.round(mm / 25.4 * DPI);

// 計算排版：在紙張上放幾張（自動選擇直放或橫放較多者）
export function layoutGrid(sheet, photo, gap = 2, margin = 2) {
  const fit = (W, H) => ({ cols: Math.max(0, Math.floor((W - margin * 2 + gap) / (photo.w + gap))), rows: Math.max(0, Math.floor((H - margin * 2 + gap) / (photo.h + gap))), W, H });
  const a = fit(sheet.w, sheet.h), b = fit(sheet.h, sheet.w);
  return a.cols * a.rows >= b.cols * b.rows ? a : b;
}

export function render(root, t) {
  const st = { size: 'two', cw: 35, ch: 45, sheet: '4x6', count: 0, lines: true, targetKB: 0, rot: 0, guide: true };
  let base = null, view = null;
  root.append(toolHeader(t, { extra: '用手機或相機拍的照片，裁成標準的一吋或兩吋證件照，可輸出單張電子檔（指定檔案大小），或排在 4×6 相紙、A4 上拿去沖印。' }));

  const photoSize = () => (st.size === 'custom' ? { w: st.cw, h: st.ch } : SIZES[st.size]);
  const guide = (g, r, scale) => {
    if (!st.guide) return;
    g.save();
    g.setLineDash([6 / scale, 5 / scale]); g.lineWidth = 1.5 / scale; g.strokeStyle = '#8fc8f2';
    // 頭頂約在上緣 8–12%，下巴約在 80–85%；人臉寬度約 55–65%
    const top = r.y + r.h * 0.1, chin = r.y + r.h * 0.83, cx = r.x + r.w / 2;
    g.beginPath(); g.moveTo(r.x, top); g.lineTo(r.x + r.w, top); g.moveTo(r.x, chin); g.lineTo(r.x + r.w, chin); g.moveTo(cx, r.y); g.lineTo(cx, r.y + r.h); g.stroke();
    g.beginPath(); g.ellipse(cx, (top + chin) / 2, r.w * 0.3, (chin - top) / 2, 0, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]); g.fillStyle = '#8fc8f2'; g.font = `${12 / scale}px sans-serif`;
    g.fillText('頭頂', r.x + 4 / scale, top - 4 / scale); g.fillText('下巴', r.x + 4 / scale, chin - 4 / scale);
    g.restore();
  };
  const cropper = createCropper({ aspect: 35 / 45, guide });
  const sizeInfo = h('div', { class: 'muted', style: { fontSize: '.85rem' } });
  const updateAspect = () => { const p = photoSize(); cropper.setAspect(p.w / p.h); const g = layoutGrid(SHEETS[st.sheet], p); sizeInfo.textContent = `輸出 ${mm2px(p.w)} × ${mm2px(p.h)} px（300 DPI）；${SHEETS[st.sheet].label}可排 ${g.cols * g.rows} 張`; };

  const customBox = h('div', { class: 'row hidden' }, numberInput(st.cw, { min: 10, max: 100, style: { width: '90px' } }, v => { st.cw = v || 35; updateAspect(); }), h('span', {}, '×'), numberInput(st.ch, { min: 10, max: 100, style: { width: '90px' } }, v => { st.ch = v || 45; updateAspect(); }), h('span', { class: 'muted' }, '公釐（mm）'));
  const editor = h('div', { class: 'hidden' });
  const emptyTip = h('p', { class: 'muted' }, '選擇照片後會出現在這裡。');
  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { if (base) base.close(); base = await decodeImage(f); st.rot = 0; view = base; editor.classList.remove('hidden'); emptyTip.classList.add('hidden'); cropper.setImage(view); updateAspect(); }
    catch (err) { toast(err.message, 'err'); }
  } });
  const rotate = d => { st.rot += d; if (view && view !== base) view.close(); view = st.rot % 360 ? transformImage(base, st.rot) : base; cropper.setImage(view); updateAspect(); };

  function cropPhoto() {
    const r = cropper.getRect(), p = photoSize();
    const c = makeCanvas(mm2px(p.w), mm2px(p.h)), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(view.source, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    return c;
  }
  async function saveSingle() {
    if (!view) return toast('請先選擇照片', 'err');
    const c = cropPhoto(), p = photoSize();
    let blob;
    if (st.targetKB > 0) { const r = await encodeToTarget({ source: c, width: c.width, height: c.height }, { targetBytes: st.targetKB * 1024, type: 'image/jpeg' }); blob = r.blob; if (!r.reached) toast(`無法壓到 ${st.targetKB} KB，已盡量縮小（${formatBytes(blob.size)}）`, 'err'); }
    else blob = await canvasToBlob(c, 'image/jpeg', 0.95);
    releaseCanvas(c);
    await saveAsFile(blob, `證件照_${p.w}x${p.h}mm.jpg`);
  }
  async function saveSheet() {
    if (!view) return toast('請先選擇照片', 'err');
    const p = photoSize(), sheet = SHEETS[st.sheet], gap = 2;
    const grid = layoutGrid(sheet, p, gap);
    const total = grid.cols * grid.rows;
    if (!total) return toast('照片太大，放不進這種紙張', 'err');
    const n = st.count > 0 ? Math.min(st.count, total) : total;
    const photo = cropPhoto();
    const page = makeCanvas(mm2px(grid.W), mm2px(grid.H)), g = page.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, page.width, page.height);
    const usedW = grid.cols * p.w + (grid.cols - 1) * gap, usedH = grid.rows * p.h + (grid.rows - 1) * gap;
    const ox = (grid.W - usedW) / 2, oy = (grid.H - usedH) / 2;
    for (let i = 0; i < n; i++) {
      const cx = i % grid.cols, cy = Math.floor(i / grid.cols);
      const x = mm2px(ox + cx * (p.w + gap)), y = mm2px(oy + cy * (p.h + gap));
      g.drawImage(photo, x, y, photo.width, photo.height);
      if (st.lines) { g.strokeStyle = '#c8c8c8'; g.lineWidth = 1; g.strokeRect(x - 0.5, y - 0.5, photo.width + 1, photo.height + 1); }
    }
    releaseCanvas(photo);
    const blob = await canvasToBlob(page, 'image/jpeg', 0.95); releaseCanvas(page);
    await saveAsFile(blob, `證件照排版_${st.sheet === 'a4' ? 'A4' : '4x6'}_${n}張.jpg`);
  }

  editor.append(
    h('div', { class: 'tool-bar' },
      h('button', { class: 'btn small', onclick: () => rotate(-90) }, '↺ 左轉'),
      h('button', { class: 'btn small', onclick: () => rotate(90) }, '↻ 右轉'),
      checkbox('顯示臉部對齊輔助線', st.guide, v => { st.guide = v; cropper.redraw(); })),
    h('div', { style: { margin: '12px 0 6px' } }, cropper.el),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '拖曳與縮放裁切框，讓頭頂對齊上方虛線、下巴對齊下方虛線、臉在橢圓中央。正式證件規定以各機關公告為準。'));

  root.append(
    h('div', { class: 'layout-2' },
      h('div', { class: 'panel' },
        h('h3', {}, '① 選擇照片與尺寸'),
        h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇照片'), h('small', {}, '建議白色或淺色背景、正面、光線均勻'), pick),
        h('div', { class: 'fields', style: { marginTop: '14px' } },
          field('證件照尺寸', select(Object.entries(SIZES).map(([k, v]) => [k, v.label]), st.size, v => { st.size = v; customBox.classList.toggle('hidden', v !== 'custom'); updateAspect(); }), { wide: true })),
        customBox,
        h('h3', { style: { marginTop: '18px' } }, '② 輸出'),
        h('div', { class: 'fields' },
          field('電子檔限制大小（KB，0 = 不限）', numberInput(st.targetKB, { min: 0, step: 10 }, v => { st.targetKB = Math.max(0, v || 0); }), { hint: '報名系統常要求 2 MB 或 500 KB 以內' }),
          field('排版紙張', select(Object.entries(SHEETS).map(([k, v]) => [k, v.label]), st.sheet, v => { st.sheet = v; updateAspect(); })),
          field('排版張數（0 = 排滿）', numberInput(st.count, { min: 0 }, v => { st.count = Math.max(0, v | 0); })),
          h('div', { class: 'field' }, h('span', {}, ' '), checkbox('加上淡灰色裁切線', st.lines, v => { st.lines = v; }))),
        sizeInfo,
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: saveSingle }, '儲存單張電子檔…'),
          h('button', { class: 'btn', onclick: saveSheet }, '儲存排版列印檔…')),
        h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '排版檔為 300 DPI 的 JPG，到超商或相片沖印店選「4×6 相片」原尺寸列印即可；A4 用一般印表機列印時請選「實際大小／100%」。')),
      h('div', { class: 'panel' }, h('h3', {}, '③ 對齊裁切'), editor, emptyTip)));
  updateAspect();
}
