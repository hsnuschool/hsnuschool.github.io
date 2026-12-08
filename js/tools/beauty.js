// 照片美膚：磨皮、紋理、提亮、膚色、去痘、整體亮度對比；可放大檢視；多人照可選範圍；本機處理
import { h, toolHeader, segmented, select, rangeInput, checkbox, toast, saveAsFile, splitName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { beautify } from '../core/beauty.js';

const WORK_MAX = 4000, OUT_MAX = 6000;
const PRESETS = {
  natural: { smooth: 35, texture: 40, bright: 15, tone: 0, warm: 0, label: '自然' },
  soft: { smooth: 60, texture: 25, bright: 25, tone: 10, warm: 0, label: '柔膚' },
  bright: { smooth: 45, texture: 30, bright: 45, tone: 20, warm: -5, label: '亮白' },
  rosy: { smooth: 45, texture: 30, bright: 20, tone: -25, warm: 10, label: '紅潤' },
};

export function render(root, t) {
  const s = { ...PRESETS.natural, gBright: 0, gContrast: 0, gSat: 0, area: 'auto', tool: 'spot', brush: 26, showMask: false };
  let file = null, full = null, levels = new Map(), strokes = [], spots = [], history = [];
  const opts = () => ({ ...s, strokes, spots });

  root.append(toolHeader(t, { extra: '磨皮、提亮、調整膚色、去痘斑，再調整整張照片的亮度對比。可以放大檢查細節，多人合照也能全部一起修或只修某一位。照片在你的裝置上處理，不會上傳。' }));

  // ── 檢視器（可縮放、平移）──
  const view = h('canvas', { class: 'beauty-view' });
  const empty = h('p', { class: 'muted', style: { padding: '40px 10px', textAlign: 'center' } }, '選擇一張照片開始');
  const stage = h('div', { class: 'beauty-stage' }, empty, view);
  view.classList.add('hidden');
  const zoomLabel = h('span', { class: 'muted', style: { minWidth: '52px', textAlign: 'center', fontSize: '.85rem' } }, '');
  let z = 1, ncx = 0.5, ncy = 0.5, showOrig = false, lastFrame = null, VW = 0, VH = 0, dpr = 1;

  function layout() {
    if (!full) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    VW = Math.max(240, stage.clientWidth);
    VH = Math.round(Math.min(innerHeight * 0.7, Math.max(300, VW * full.h / full.w)));
    view.style.width = VW + 'px'; view.style.height = VH + 'px';
    view.width = Math.round(VW * dpr); view.height = Math.round(VH * dpr);
  }
  const fitScale = () => Math.min(VW / full.w, VH / full.h);
  function region() { // 目前看得到的範圍（以 full 的像素為單位）
    const sc = fitScale() * z, w = VW / sc, hh = VH / sc;
    let x0 = ncx * full.w - w / 2, y0 = ncy * full.h - hh / 2;
    if (w >= full.w) x0 = (full.w - w) / 2; else x0 = Math.max(0, Math.min(full.w - w, x0));
    if (hh >= full.h) y0 = (full.h - hh) / 2; else y0 = Math.max(0, Math.min(full.h - hh, y0));
    ncx = (x0 + w / 2) / full.w; ncy = (y0 + hh / 2) / full.h;
    return { x0, y0, w, h: hh, sc };
  }
  function level(need) { // 依需要的解析度取縮圖（快取）
    const steps = [1000, 1500, 2200, 3200];
    const W = Math.min(full.w, steps.find(v => v >= need) || full.w);
    if (!levels.has(W)) {
      const H = Math.round(full.h * W / full.w), c = makeCanvas(W, H);
      const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(full.canvas, 0, 0, W, H);
      levels.set(W, c);
    }
    return levels.get(W);
  }
  function quickDraw() { // 拖曳、縮放時先用上一張結果移動，放開後再重新運算
    if (!lastFrame) return;
    const R = region(), g = view.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#e9edf2'; g.fillRect(0, 0, VW, VH);
    const f = lastFrame;
    g.imageSmoothingQuality = 'high';
    g.drawImage(f.canvas, (f.x - R.x0) * R.sc, (f.y - R.y0) * R.sc, f.w * R.sc, f.h * R.sc);
    zoomLabel.textContent = Math.round(R.sc * 100) + '%';
  }
  let busy = false, again = false;
  async function renderView() {
    if (!full) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      await new Promise(r => setTimeout(r, 0));
      const R = region();
      const lc = level(full.w * R.sc * dpr), k = lc.width / full.w;
      const margin = Math.round(Math.min(lc.width, lc.height) * 0.03) + 8;
      const cx0 = Math.max(0, Math.floor(R.x0 * k) - margin), cy0 = Math.max(0, Math.floor(R.y0 * k) - margin);
      const cx1 = Math.min(lc.width, Math.ceil((R.x0 + R.w) * k) + margin), cy1 = Math.min(lc.height, Math.ceil((R.y0 + R.h) * k) + margin);
      const cw = cx1 - cx0, ch = cy1 - cy0;
      const src = lc.getContext('2d', { willReadFrequently: true }).getImageData(cx0, cy0, cw, ch);
      let pixels = src.data, mask = null;
      if (!showOrig) { const r = beautify(src, { ...opts(), frame: { x: cx0, y: cy0, W: lc.width, H: lc.height } }); pixels = r.out; mask = r.mask; }
      const img = new ImageData(new Uint8ClampedArray(pixels), cw, ch);
      if (s.showMask && mask) for (let p = 0, i = 0; p < mask.length; p++, i += 4) { const m = mask[p]; img.data[i] = img.data[i] * (1 - m * 0.45) + 255 * m * 0.45; img.data[i + 1] *= 1 - m * 0.3; img.data[i + 2] *= 1 - m * 0.3; }
      const tmp = makeCanvas(cw, ch); tmp.getContext('2d').putImageData(img, 0, 0);
      if (lastFrame) releaseCanvas(lastFrame.canvas);
      lastFrame = { canvas: tmp, x: cx0 / k, y: cy0 / k, w: cw / k, h: ch / k };
      quickDraw();
    } finally { busy = false; if (again) { again = false; renderView(); } }
  }
  let tm; const schedule = (ms = 80) => { clearTimeout(tm); tm = setTimeout(renderView, ms); };
  function setZoom(nz, ax = VW / 2, ay = VH / 2) { // 以 (ax, ay) 為中心縮放
    if (!full) return;
    const R = region(), fx = R.x0 + ax / R.sc, fy = R.y0 + ay / R.sc;
    z = Math.max(1, Math.min(nz, 8 / fitScale()));
    const sc = fitScale() * z;
    ncx = (fx - ax / sc + VW / sc / 2) / full.w; ncy = (fy - ay / sc + VH / sc / 2) / full.h;
    quickDraw(); schedule(150);
  }

  // ── 指標操作：移動、筆刷、雙指縮放 ──
  const pointers = new Map(); let pan = null, pinch = null, cur = null;
  const local = e => { const b = view.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const toNorm = ([px, py]) => { const R = region(); return [(R.x0 + px / R.sc) / full.w, (R.y0 + py / R.sc) / full.h]; };
  view.addEventListener('pointerdown', e => {
    if (!full) return; e.preventDefault(); view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) { // 雙指：取消剛開始的筆刷，改成縮放
      if (cur) { strokes.pop(); history.pop(); cur = null; }
      if (s.tool === 'spot' && history[history.length - 1] === 'spot' && Date.now() - lastSpotAt < 400) { spots.pop(); history.pop(); }
      const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; pan = null; return;
    }
    const p = local(e);
    if (s.tool === 'view' || e.button === 1) { pan = { p, cx: ncx, cy: ncy }; view.style.cursor = 'grabbing'; return; }
    const [nx, ny] = toNorm(p), r = s.brush / 2 / region().sc / full.w;
    if (s.tool === 'spot') { spots.push({ x: nx, y: ny, r: r * 0.8 }); history.push('spot'); lastSpotAt = Date.now(); renderView(); return; }
    cur = { add: s.tool === 'add', r, pts: [[nx, ny]] }; strokes.push(cur); history.push('stroke'); schedule();
  });
  let lastSpotAt = 0;
  view.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, local(e));
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      setZoom(pinch.z * d / pinch.d, pinch.mid[0], pinch.mid[1]); return;
    }
    if (pan) { const p = local(e), sc = region().sc; ncx = pan.cx - (p[0] - pan.p[0]) / sc / full.w; ncy = pan.cy - (p[1] - pan.p[1]) / sc / full.h; quickDraw(); return; }
    if (cur) { cur.pts.push(toNorm(local(e))); schedule(); }
  });
  const up = e => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pan) { pan = null; view.style.cursor = ''; schedule(30); }
    if (cur) { cur = null; renderView(); }
  };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', e => { if (!full) return; e.preventDefault(); const [x, y] = local(e); setZoom(z * (e.deltaY < 0 ? 1.2 : 1 / 1.2), x, y); }, { passive: false });
  view.addEventListener('dblclick', e => { const [x, y] = local(e); setZoom(z > 1.5 ? 1 : 3, x, y); });

  const zoomBar = h('div', { class: 'row', style: { gap: '6px' } },
    h('button', { class: 'btn small', title: '縮小', onclick: () => setZoom(z / 1.5) }, '－'), zoomLabel,
    h('button', { class: 'btn small', title: '放大', onclick: () => setZoom(z * 1.5) }, '＋'),
    h('button', { class: 'btn small', onclick: () => { z = 1; ncx = ncy = 0.5; quickDraw(); schedule(30); } }, '整張'),
    h('button', { class: 'btn small', title: '照片原始像素 1:1', onclick: () => setZoom(1 / fitScale()) }, '100%'));
  const holdBtn = h('button', { class: 'btn small', type: 'button' }, '按住看原圖');
  holdBtn.addEventListener('pointerdown', e => { e.preventDefault(); showOrig = true; renderView(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => holdBtn.addEventListener(ev, () => { if (showOrig) { showOrig = false; renderView(); } }));

  async function load(f) {
    if (!f) return;
    try {
      const im = await decodeImage(f);
      const k = Math.min(1, WORK_MAX / Math.max(im.width, im.height)), w = Math.round(im.width * k), hh = Math.round(im.height * k);
      const c = makeCanvas(w, hh); c.getContext('2d').drawImage(im.source, 0, 0, w, hh); im.close();
      for (const lc of levels.values()) releaseCanvas(lc);
      levels = new Map();
      if (full) releaseCanvas(full.canvas);
      full = { canvas: c, w, h: hh }; file = f; strokes = []; spots = []; history = []; z = 1; ncx = ncy = 0.5;
      empty.classList.add('hidden'); view.classList.remove('hidden'); saveBtn.disabled = false;
      layout(); renderView();
    } catch (e) { toast('無法讀取圖片：' + e.message, 'err'); }
  }

  // ── 控制面板 ──
  const sliders = {};
  const markPreset = k => presetSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(!!k && b.textContent === PRESETS[k].label)));
  let applyingPreset = false;
  const presetSeg = segmented(Object.entries(PRESETS).map(([k, v]) => [k, v.label]), 'natural', k => {
    Object.assign(s, PRESETS[k]); applyingPreset = true;
    for (const key of ['smooth', 'texture', 'bright', 'tone', 'warm']) { const inp = sliders[key].querySelector('input'); inp.value = s[key]; inp.dispatchEvent(new Event('input')); }
    applyingPreset = false; markPreset(k);
  });
  const slider = (key, label, min, max, fmt, preset = true) => {
    const r = rangeInput(s[key], min, max, 1, v => { s[key] = v; if (preset && !applyingPreset) markPreset(null); schedule(); }, fmt);
    sliders[key] = r; return h('div', { class: 'field' }, h('span', {}, label), r);
  };
  const signed = (neg, pos) => v => (v > 0 ? `${pos} ${v}` : v < 0 ? `${neg} ${-v}` : '0');

  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: e => { load(e.target.files[0]); e.target.value = ''; } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇或拖曳一張照片'), h('small', {}, 'JPG、PNG、HEIC（iPhone）；單人或多人合照都可以'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); });

  const areaHelp = { auto: '自動找出照片中所有人的皮膚一起修（多人合照也適用）。不想修的人或地方，用「排除範圍」塗掉。', manual: '一開始什麼都不修，只修你用「加入範圍」塗過的地方，適合合照中只修某一位。', whole: '整張照片都套用（不判斷膚色），適合臉部特寫或膚色判斷不準時。' };
  const areaTip = h('small', { class: 'muted' }, areaHelp[s.area]);
  const toolTip = { view: '拖曳移動畫面；滾輪、雙指或上方按鈕縮放（雙擊快速放大）', spot: '在痘痘、斑點上點一下就會修掉；放大後點更精準', add: '在要美膚的皮膚上塗抹', remove: '在不想被修的地方塗抹（眉毛、嘴唇、頭髮、背景，或合照中的其他人）' };
  const tip = h('small', { class: 'muted' }, toolTip[s.tool]);
  const toolSeg = segmented([['view', '移動'], ['spot', '去痘斑'], ['add', '加入範圍'], ['remove', '排除範圍']], s.tool, v => { s.tool = v; tip.textContent = toolTip[v]; view.style.cursor = v === 'view' ? 'grab' : 'crosshair'; });

  const saveBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => saveAsFile(async () => {
    const im = await decodeImage(file);
    const k = Math.min(1, OUT_MAX / Math.max(im.width, im.height)), w = Math.round(im.width * k), hh = Math.round(im.height * k);
    const c = makeCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im.source, 0, 0, w, hh); im.close();
    const { out } = beautify(g.getImageData(0, 0, w, hh), opts());
    g.putImageData(new ImageData(out, w, hh), 0, 0);
    const png = /png$/i.test(file.type), blob = await canvasToBlob(c, png ? 'image/png' : 'image/jpeg', 0.94); releaseCanvas(c); return blob;
  }, `${splitName(file.name)[0]}_美膚.${/png$/i.test(file.type) ? 'png' : 'jpg'}`) }, '儲存照片…');

  const settings = h('div', { class: 'panel' }, drop,
    h('h3', { style: { marginTop: '18px' } }, '美膚範圍'),
    select([['auto', '自動：所有人的皮膚'], ['manual', '只修我塗的地方'], ['whole', '整張照片']], s.area, v => { s.area = v; areaTip.textContent = areaHelp[v]; if (v === 'manual') toolSeg.querySelectorAll('button')[2].click(); schedule(); }),
    areaTip,
    h('h3', { style: { marginTop: '18px' } }, '美膚風格'), presetSeg,
    h('div', { class: 'fields', style: { marginTop: '12px' } },
      slider('smooth', '磨皮', 0, 100, v => v),
      slider('texture', '保留紋理（越高越自然）', 0, 100, v => v),
      slider('bright', '提亮膚色', 0, 100, v => v),
      slider('tone', '膚色', -50, 50, signed('紅潤', '白皙')),
      slider('warm', '膚色冷暖', -50, 50, signed('冷', '暖'))),
    h('h3', { style: { marginTop: '18px' } }, '整張照片'),
    h('div', { class: 'fields' },
      slider('gBright', '亮度', -50, 50, signed('暗', '亮'), false),
      slider('gContrast', '對比', -50, 50, signed('柔', '強'), false),
      slider('gSat', '飽和度', -50, 50, signed('淡', '濃'), false)),
    h('h3', { style: { marginTop: '18px' } }, '局部修飾'), toolSeg, h('div', {}, tip),
    h('div', { class: 'field', style: { marginTop: '8px' } }, h('span', {}, '筆刷大小（螢幕上）'), rangeInput(s.brush, 8, 90, 2, v => { s.brush = v; }, v => v + ' px')),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn small', onclick: () => { const k = history.pop(); if (k === 'spot') spots.pop(); else if (k === 'stroke') strokes.pop(); renderView(); } }, '復原一步'),
      h('button', { class: 'btn small', onclick: () => { strokes = []; spots = []; history = []; renderView(); } }, '清除局部修飾'),
      checkbox('顯示美膚範圍（紅色）', s.showMask, v => { s.showMask = v; renderView(); })),
    h('div', { class: 'actions' }, saveBtn));

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '多張照片套用目前的風格與亮度設定（局部修飾只用在上方單張）', defaultPattern: '{name}_美膚',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (f, ctx) => {
      const im = await decodeImage(f);
      const k = Math.min(1, OUT_MAX / Math.max(im.width, im.height)), w = Math.round(im.width * k), hh = Math.round(im.height * k);
      const c = makeCanvas(w, hh), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im.source, 0, 0, w, hh); im.close(); ctx.progress(0.2);
      const { out } = beautify(g.getImageData(0, 0, w, hh), { ...s, area: s.area === 'manual' ? 'auto' : s.area, strokes: [], spots: [] }); ctx.progress(0.85);
      g.putImageData(new ImageData(out, w, hh), 0, 0);
      const png = /png$/i.test(f.type), blob = await canvasToBlob(c, png ? 'image/png' : 'image/jpeg', 0.94); releaseCanvas(c);
      return [{ name: ctx.outName(png ? 'png' : 'jpg'), blob }];
    },
  });

  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '10px' } }, zoomBar, holdBtn),
      stage,
      h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '8px' } }, '放大檢視：滑鼠滾輪、手機雙指、雙擊，或上方 ＋／100%。選「移動」可以拖曳畫面。'))));
  root.append(h('details', { class: 'panel' }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '批次：多張照片套用相同設定'), h('div', { style: { marginTop: '12px' } }, batch.el)));
  window.addEventListener('resize', () => { if (root.isConnected && full) { layout(); renderView(); } });
}
