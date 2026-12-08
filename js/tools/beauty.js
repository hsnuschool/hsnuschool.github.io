// 照片美膚：磨皮、保留紋理、提亮、膚色、去痘；可筆刷調整範圍；本機處理
import { h, toolHeader, segmented, rangeInput, checkbox, toast, saveAsFile, splitName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { beautify } from '../core/beauty.js';

const PREVIEW_MAX = 1200, OUT_MAX = 6000;
const PRESETS = {
  natural: { smooth: 35, texture: 40, bright: 15, tone: 0, warm: 0, label: '自然' },
  soft: { smooth: 60, texture: 25, bright: 25, tone: 10, warm: 0, label: '柔膚' },
  bright: { smooth: 45, texture: 30, bright: 45, tone: 20, warm: -5, label: '亮白' },
  rosy: { smooth: 45, texture: 30, bright: 20, tone: -25, warm: 10, label: '紅潤' },
};

function toImageData(source, w, hh) {
  const c = makeCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(source, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh); releaseCanvas(c); return d;
}

export function render(root, t) {
  const s = { ...PRESETS.natural, whole: false, tool: 'spot', brush: 3, showMask: false };
  let file = null, prev = null, strokes = [], spots = [], lastMask = null, history = [];
  root.append(toolHeader(t, { extra: '磨皮、提亮、調整膚色、去痘斑，保留皮膚紋理不會「塑膠臉」。只處理膚色區域，背景與頭髮不受影響；照片在你的裝置上處理，不會上傳。' }));

  const view = h('canvas', { class: 'beauty-view' }); view.classList.add('hidden');
  const empty = h('p', { class: 'muted', style: { padding: '40px 10px', textAlign: 'center' } }, '選擇一張照片開始');
  const stage = h('div', { class: 'collage-stage beauty-stage' }, empty, view);
  const tip = h('small', { class: 'muted' });

  // 預覽
  let busy = false, again = false, scale = 1, showOrig = false;
  async function redraw() {
    if (!prev) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      await new Promise(r => setTimeout(r, 0));
      const { out, mask } = beautify(prev.data, { ...s, strokes, spots });
      lastMask = mask;
      const img = new ImageData(showOrig ? new Uint8ClampedArray(prev.data.data) : out, prev.w, prev.h);
      if (s.showMask && !showOrig) for (let p = 0, i = 0; p < mask.length; p++, i += 4) { const m = mask[p]; img.data[i] = img.data[i] * (1 - m * 0.45) + 255 * m * 0.45; img.data[i + 1] *= 1 - m * 0.3; img.data[i + 2] *= 1 - m * 0.3; }
      view.width = prev.w; view.height = prev.h; view.getContext('2d').putImageData(img, 0, 0);
      const boxW = Math.max(240, stage.clientWidth - 24), maxH = Math.max(320, innerHeight * 0.68);
      scale = Math.min(boxW / prev.w, maxH / prev.h, 2);
      view.style.width = Math.round(prev.w * scale) + 'px'; view.style.height = Math.round(prev.h * scale) + 'px';
    } finally { busy = false; if (again) { again = false; redraw(); } }
  }
  let tm; const schedule = () => { clearTimeout(tm); tm = setTimeout(redraw, 80); };

  async function load(f) {
    if (!f) return;
    try {
      const im = await decodeImage(f);
      const k = Math.min(1, PREVIEW_MAX / Math.max(im.width, im.height)), w = Math.round(im.width * k), hh = Math.round(im.height * k);
      prev = { data: toImageData(im.source, w, hh), w, h: hh }; im.close();
      file = f; strokes = []; spots = []; history = [];
      empty.classList.add('hidden'); view.classList.remove('hidden'); saveBtn.disabled = false;
      redraw();
    } catch (e) { toast('無法讀取圖片：' + e.message, 'err'); }
  }

  // 筆刷：去痘／加入美膚範圍／排除範圍
  let cur = null;
  const pt = e => { const b = view.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  const brushR = () => (s.brush / 100) * (prev ? Math.min(prev.w, prev.h) / prev.w : 1) * (s.tool === 'spot' ? 0.6 : 2.2);
  view.addEventListener('pointerdown', e => {
    if (!prev) return; e.preventDefault(); view.setPointerCapture(e.pointerId);
    const [x, y] = pt(e);
    if (s.tool === 'spot') { spots.push({ x, y, r: brushR() }); history.push('spot'); redraw(); return; }
    cur = { add: s.tool === 'add', r: brushR(), pts: [[x, y]] }; strokes.push(cur); history.push('stroke'); schedule();
  });
  view.addEventListener('pointermove', e => { if (cur) { cur.pts.push(pt(e)); schedule(); } });
  const end = () => { if (cur) { cur = null; redraw(); } };
  view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);

  // 控制
  const sliders = {};
  const slider = (key, label, min, max, fmt) => {
    const r = rangeInput(s[key], min, max, 1, v => { s[key] = v; presetSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false')); schedule(); }, fmt);
    sliders[key] = r; return h('div', { class: 'field' }, h('span', {}, label), r);
  };
  const presetSeg = segmented(Object.entries(PRESETS).map(([k, v]) => [k, v.label]), 'natural', k => {
    Object.assign(s, PRESETS[k]); for (const key of ['smooth', 'texture', 'bright', 'tone', 'warm']) { const inp = sliders[key].querySelector('input'); inp.value = s[key]; inp.dispatchEvent(new Event('input')); }
    presetSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.textContent === PRESETS[k].label)));
  });

  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: e => { load(e.target.files[0]); e.target.value = ''; } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇或拖曳一張照片'), h('small', {}, 'JPG、PNG、HEIC（iPhone）'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); });

  const saveBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => saveAsFile(async () => {
    const im = await decodeImage(file);
    const k = Math.min(1, OUT_MAX / Math.max(im.width, im.height)), w = Math.round(im.width * k), hh = Math.round(im.height * k);
    const d = toImageData(im.source, w, hh); im.close();
    const { out } = beautify(d, { ...s, strokes, spots });
    const c = makeCanvas(w, hh); c.getContext('2d').putImageData(new ImageData(out, w, hh), 0, 0);
    const png = /png$/i.test(file.type);
    const blob = await canvasToBlob(c, png ? 'image/png' : 'image/jpeg', 0.94); releaseCanvas(c); return blob;
  }, `${splitName(file.name)[0]}_美膚.${/png$/i.test(file.type) ? 'png' : 'jpg'}`) }, '儲存照片…');

  const holdBtn = h('button', { class: 'btn small', type: 'button' }, '按住看原圖');
  const hold = v => { showOrig = v; redraw(); };
  holdBtn.addEventListener('pointerdown', e => { e.preventDefault(); hold(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => holdBtn.addEventListener(ev, () => showOrig && hold(false)));

  const toolTip = { spot: '在痘痘、斑點上點一下就會修掉（可連續點）', add: '在沒被美化到的皮膚上塗抹（例如偏暗的臉頰、脖子）', remove: '在不想被磨平的地方塗抹（例如眉毛、嘴唇、頭髮、背景）' };
  tip.textContent = toolTip[s.tool];
  const settings = h('div', { class: 'panel' }, drop,
    h('h3', { style: { marginTop: '18px' } }, '風格'), presetSeg,
    h('div', { class: 'fields', style: { marginTop: '12px' } },
      slider('smooth', '磨皮', 0, 100, v => v),
      slider('texture', '保留紋理（越高越自然）', 0, 100, v => v),
      slider('bright', '提亮膚色', 0, 100, v => v),
      slider('tone', '膚色（左：紅潤　右：白皙）', -50, 50, v => (v > 0 ? '白皙 ' + v : v < 0 ? '紅潤 ' + -v : '原色')),
      slider('warm', '冷暖', -50, 50, v => (v > 0 ? '暖 ' + v : v < 0 ? '冷 ' + -v : '0')),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('套用整張照片（不判斷膚色）', s.whole, v => { s.whole = v; schedule(); }))),
    h('h3', { style: { marginTop: '18px' } }, '局部修飾'),
    segmented([['spot', '去痘斑'], ['add', '加入美膚範圍'], ['remove', '排除範圍']], s.tool, v => { s.tool = v; tip.textContent = toolTip[v]; }),
    h('div', {}, tip),
    h('div', { class: 'field', style: { marginTop: '8px' } }, h('span', {}, '筆刷大小'), rangeInput(s.brush, 1, 10, 0.5, v => { s.brush = v; })),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn small', onclick: () => { const k = history.pop(); if (k === 'spot') spots.pop(); else if (k === 'stroke') strokes.pop(); redraw(); } }, '復原一步'),
      h('button', { class: 'btn small', onclick: () => { strokes = []; spots = []; history = []; redraw(); } }, '清除全部修飾'),
      checkbox('顯示美膚範圍（紅色）', s.showMask, v => { s.showMask = v; redraw(); })),
    h('div', { class: 'actions' }, saveBtn));

  // 批次：多張套用相同的風格設定（不含局部修飾）
  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '多張照片套用目前的風格與數值（局部修飾只用在上方單張）', defaultPattern: '{name}_美膚',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (f, ctx) => {
      const im = await decodeImage(f);
      const k = Math.min(1, OUT_MAX / Math.max(im.width, im.height)), w = Math.round(im.width * k), hh = Math.round(im.height * k);
      const d = toImageData(im.source, w, hh); im.close(); ctx.progress(0.2);
      const { out } = beautify(d, { ...s, strokes: [], spots: [] }); ctx.progress(0.85);
      const c = makeCanvas(w, hh); c.getContext('2d').putImageData(new ImageData(out, w, hh), 0, 0);
      const png = /png$/i.test(f.type), blob = await canvasToBlob(c, png ? 'image/png' : 'image/jpeg', 0.94); releaseCanvas(c);
      return [{ name: ctx.outName(png ? 'png' : 'jpg'), blob }];
    },
  });

  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' }, h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '10px' } }, h('h3', { style: { margin: 0 } }, '預覽'), holdBtn), stage,
      h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '8px' } }, '提示：效果寧可淡一點比較自然；儲存時會用原始解析度重新處理。'))));
  root.append(h('details', { class: 'panel' }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '批次：多張照片套用相同設定'), h('div', { style: { marginTop: '12px' } }, batch.el)));
  window.addEventListener('resize', () => { if (root.isConnected && prev) schedule(); });
}
