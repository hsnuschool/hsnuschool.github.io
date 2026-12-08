// 圖片去背（純色背景）：自動找出與邊緣相連的背景色並去除，再用筆刷修補。非 AI，全部在本機。
import { h, toolHeader, field, select, segmented, rangeInput, checkbox, toast, saveAsFile, splitName } from '../core/ui.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';

const WORK_MAX = 1800;

// 取邊緣像素的主要顏色（4 bit 分桶）
function borderColors(d, w, hh, n = 3) {
  const buckets = new Map();
  const add = i => { const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); const b = buckets.get(k) || { c: 0, r: 0, g: 0, b: 0 }; b.c++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; buckets.set(k, b); };
  for (let x = 0; x < w; x++) { add(x * 4); add(((hh - 1) * w + x) * 4); }
  for (let y = 0; y < hh; y++) { add(y * w * 4); add((y * w + w - 1) * 4); }
  const total = 2 * (w + hh);
  return [...buckets.values()].sort((a, b) => b.c - a.c).filter((b, i) => i === 0 || b.c > total * 0.08).slice(0, n).map(b => [b.r / b.c, b.g / b.c, b.b / b.c]);
}

export function render(root, t) {
  const s = { tol: 28, feather: 1.5, shrink: 1, mode: 'edge', tool: 'erase', brush: 30, out: 'png', bgColor: '#ffffff', trim: false };
  let img = null, file = null, W = 0, H = 0, src = null, mask = null, autoMask = null, bgCols = [], strokes = [], picking = false;

  root.append(toolHeader(t, { extra: '適合白紙上的作品、掃描的畫、白底或單色背景的照片：自動去掉背景，再用筆刷修補細節，輸出透明 PNG。這不是 AI，複雜背景或人像請等「AI 圖片去背」。' }));

  const view = h('canvas', { class: 'bg-view', 'aria-label': '去背預覽，可用筆刷修補' });
  const empty = h('p', { class: 'muted', style: { padding: '40px 10px', textAlign: 'center' } }, '選擇一張圖片開始');
  const stage = h('div', { class: 'collage-stage' }, empty, view);
  view.classList.add('hidden');
  const colorChips = h('div', { class: 'row', style: { gap: '6px' } });
  const info = h('small', { class: 'muted' });

  function renderChips() {
    colorChips.innerHTML = '';
    bgCols.forEach((c, i) => colorChips.append(h('button', { class: 'chip-color', title: '點一下移除這個背景色', style: { background: `rgb(${c.map(Math.round).join(',')})` }, onclick: () => { bgCols.splice(i, 1); renderChips(); compute(); } })));
    colorChips.append(h('button', { class: 'btn small', onclick: () => { picking = true; view.style.cursor = 'copy'; toast('在預覽圖上點一下要去掉的顏色'); } }, '＋ 點選背景色'));
  }

  function compute() {
    if (!src) return;
    const d = src.data, n = W * H, thr = (s.tol / 100) * 255 * 1.2, thr2 = thr * thr;
    const isBg = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      for (const c of bgCols) { const dr = d[i] - c[0], dg = d[i + 1] - c[1], db = d[i + 2] - c[2]; if (dr * dr * 0.9 + dg * dg * 1.2 + db * db * 0.9 <= thr2) { isBg[p] = 1; break; } }
    }
    let rm = isBg;
    if (s.mode === 'edge') { // 只去掉與邊緣相連的背景
      rm = new Uint8Array(n); const q = new Int32Array(n); let qh = 0, qt = 0;
      const push = p => { if (isBg[p] && !rm[p]) { rm[p] = 1; q[qt++] = p; } };
      for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
      for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
      while (qh < qt) { const p = q[qh++], x = p % W, y = (p / W) | 0; if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (y > 0) push(p - W); if (y < H - 1) push(p + W); }
    }
    let a = new Uint8Array(n); for (let p = 0; p < n; p++) a[p] = rm[p] ? 0 : 255;
    for (let k = 0; k < s.shrink; k++) { // 邊緣內縮，去掉白邊
      const b = a.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (a[p] && (!a[p - 1] || !a[p + 1] || !a[p - W] || !a[p + W])) b[p] = 0; }
      a = b;
    }
    autoMask = a; applyStrokes();
  }
  function applyStrokes() {
    mask = new Float32Array(W * H); for (let p = 0; p < mask.length; p++) mask[p] = autoMask[p];
    for (const st of strokes) for (const [cx, cy] of st.pts) {
      const r = st.r, r2 = r * r, x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r)), y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) mask[y * W + x] = st.keep ? 255 : 0;
    }
    if (s.feather > 0) { // 邊緣柔化（兩次方塊模糊）
      const r = Math.max(1, Math.round(s.feather)), tmp = new Float32Array(W * H);
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < H; y++) { let acc = 0; const row = y * W; for (let x = -r; x < W; x++) { if (x + r < W) acc += mask[row + x + r]; if (x - r - 1 >= 0) acc -= mask[row + x - r - 1]; if (x >= 0) tmp[row + x] = acc / (2 * r + 1); } }
        for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y < H; y++) { if (y + r < H) acc += tmp[(y + r) * W + x]; if (y - r - 1 >= 0) acc -= tmp[(y - r - 1) * W + x]; if (y >= 0) mask[y * W + x] = acc / (2 * r + 1); } }
      }
    }
    draw();
  }
  function maskCanvas(w = W, hh = H) {
    const c = makeCanvas(W, H), g = c.getContext('2d'), id = g.createImageData(W, H);
    for (let p = 0, i = 0; p < mask.length; p++, i += 4) { id.data[i + 3] = mask[p]; }
    g.putImageData(id, 0, 0);
    if (w === W && hh === H) return c;
    const c2 = makeCanvas(w, hh); const g2 = c2.getContext('2d'); g2.imageSmoothingQuality = 'high'; g2.drawImage(c, 0, 0, w, hh); releaseCanvas(c); return c2;
  }
  function composite(source, w, hh, bg) {
    const out = makeCanvas(w, hh), g = out.getContext('2d');
    g.drawImage(source, 0, 0, w, hh);
    const m = maskCanvas(w, hh); g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); releaseCanvas(m);
    g.globalCompositeOperation = 'source-over';
    if (bg) { const f = makeCanvas(w, hh), fg = f.getContext('2d'); fg.fillStyle = bg; fg.fillRect(0, 0, w, hh); fg.drawImage(out, 0, 0); releaseCanvas(out); return f; }
    return out;
  }
  let scale = 1;
  function draw() {
    if (!mask) return;
    const boxW = Math.max(240, stage.clientWidth - 24), maxH = Math.max(320, innerHeight * 0.65);
    scale = Math.min(boxW / W, maxH / H, 1);
    const c = composite(img.workCanvas, W, H, null);
    view.width = W; view.height = H; view.style.width = Math.round(W * scale) + 'px'; view.style.height = Math.round(H * scale) + 'px';
    const g = view.getContext('2d'); g.clearRect(0, 0, W, H); g.drawImage(c, 0, 0); releaseCanvas(c);
    let removed = 0; for (let p = 0; p < mask.length; p += 7) if (mask[p] < 128) removed++;
    info.textContent = `已去除約 ${Math.round(removed * 7 / mask.length * 100)}% 的畫面`;
  }

  // 筆刷
  let cur = null;
  const pt = e => { const b = view.getBoundingClientRect(); return [(e.clientX - b.left) / scale, (e.clientY - b.top) / scale]; };
  view.addEventListener('pointerdown', e => {
    if (!mask) return; e.preventDefault();
    const [x, y] = pt(e);
    if (picking) {
      picking = false; view.style.cursor = 'crosshair';
      const i = (Math.round(y) * W + Math.round(x)) * 4, d = src.data;
      bgCols.push([d[i], d[i + 1], d[i + 2]]); renderChips(); compute(); return;
    }
    view.setPointerCapture(e.pointerId);
    cur = { keep: s.tool === 'keep', r: s.brush / scale / 2, pts: [[x, y]] }; strokes.push(cur); applyStrokes();
  });
  view.addEventListener('pointermove', e => {
    if (!cur) return; const [x, y] = pt(e), [lx, ly] = cur.pts[cur.pts.length - 1];
    const dist = Math.hypot(x - lx, y - ly), stepL = Math.max(1, cur.r / 3);
    for (let k = 1; k <= Math.ceil(dist / stepL); k++) cur.pts.push([lx + (x - lx) * k / Math.ceil(dist / stepL), ly + (y - ly) * k / Math.ceil(dist / stepL)]);
    clearTimeout(cur.t); cur.t = setTimeout(applyStrokes, 16);
  });
  const end = () => { if (cur) { cur = null; applyStrokes(); } };
  view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);

  async function load(f) {
    if (!f) return;
    try {
      if (img) { img.close?.(); releaseCanvas(img.workCanvas); }
      const im = await decodeImage(f); file = f;
      const k = Math.min(1, WORK_MAX / Math.max(im.width, im.height));
      W = Math.round(im.width * k); H = Math.round(im.height * k);
      const wc = makeCanvas(W, H), g = wc.getContext('2d', { willReadFrequently: true }); g.drawImage(im.source, 0, 0, W, H);
      src = g.getImageData(0, 0, W, H); img = Object.assign(im, { workCanvas: wc });
      bgCols = borderColors(src.data, W, H); strokes = []; renderChips();
      empty.classList.add('hidden'); view.classList.remove('hidden'); view.style.cursor = 'crosshair';
      compute();
    } catch (e) { toast('無法讀取圖片：' + e.message, 'err'); }
  }

  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: e => { load(e.target.files[0]); e.target.value = ''; } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇或拖曳一張圖片'), h('small', {}, '白紙上的作品、掃描圖、單色背景照片效果最好'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); });

  let tm; const recompute = () => { clearTimeout(tm); tm = setTimeout(compute, 60); };
  const bgIn = h('input', { type: 'color', value: s.bgColor, class: 'hidden', oninput: e => { s.bgColor = e.target.value; } });
  const settings = h('div', { class: 'panel' }, drop,
    h('h3', { style: { marginTop: '18px' } }, '背景顏色'), colorChips,
    h('div', { class: 'fields', style: { marginTop: '10px' } },
      h('div', { class: 'field' }, h('span', {}, '容許範圍（越大去越多）'), rangeInput(s.tol, 2, 70, 1, v => { s.tol = v; recompute(); })),
      field('去除方式', select([['edge', '只去掉和外框相連的背景（建議）'], ['all', '畫面中所有相同顏色都去掉']], s.mode, v => { s.mode = v; compute(); })),
      h('div', { class: 'field' }, h('span', {}, '邊緣內縮（去白邊）'), rangeInput(s.shrink, 0, 4, 1, v => { s.shrink = v; recompute(); }, v => v + ' px')),
      h('div', { class: 'field' }, h('span', {}, '邊緣柔化'), rangeInput(s.feather, 0, 6, 0.5, v => { s.feather = v; clearTimeout(tm); tm = setTimeout(applyStrokes, 60); }))),
    h('h3', { style: { marginTop: '18px' } }, '筆刷修補'),
    h('div', { class: 'row' }, segmented([['erase', '擦掉（變透明）'], ['keep', '補回（保留）']], s.tool, v => { s.tool = v; }),
      h('button', { class: 'btn small', onclick: () => { strokes.pop(); if (mask) applyStrokes(); } }, '復原一筆'),
      h('button', { class: 'btn small', onclick: () => { strokes = []; if (mask) applyStrokes(); } }, '清除筆刷')),
    h('div', { class: 'field', style: { marginTop: '8px' } }, h('span', {}, '筆刷大小'), rangeInput(s.brush, 6, 120, 2, v => { s.brush = v; }, v => v + ' px')),
    h('h3', { style: { marginTop: '18px' } }, '輸出'),
    h('div', { class: 'fields' },
      field('背景', select([['png', '透明（PNG）'], ['white', '白色背景（JPG）'], ['color', '自訂顏色（JPG）']], s.out, v => { s.out = v; bgIn.classList.toggle('hidden', v !== 'color'); }), {}),
      h('div', { class: 'field' }, h('span', {}, ' '), bgIn, checkbox('裁掉多餘的空白邊', s.trim, v => { s.trim = v; }))),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: exportImg }, '儲存去背圖片…')));

  async function exportImg() {
    if (!mask) { toast('請先選擇圖片'); return; }
    await saveAsFile(async () => {
      const full = await decodeImage(file);
      const bg = s.out === 'white' ? '#ffffff' : s.out === 'color' ? s.bgColor : null;
      let c = composite(full.source, full.width, full.height, bg);
      full.close?.();
      if (s.trim) {
        const k = full.width / W; let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 >= x0) {
          const pad = 2, sx = Math.max(0, Math.floor((x0 - pad) * k)), sy = Math.max(0, Math.floor((y0 - pad) * k)), ex = Math.min(c.width, Math.ceil((x1 + 1 + pad) * k)), ey = Math.min(c.height, Math.ceil((y1 + 1 + pad) * k));
          const t2 = makeCanvas(ex - sx, ey - sy); t2.getContext('2d').drawImage(c, sx, sy, ex - sx, ey - sy, 0, 0, ex - sx, ey - sy); releaseCanvas(c); c = t2;
        }
      }
      const blob = await canvasToBlob(c, bg ? 'image/jpeg' : 'image/png', 0.93); releaseCanvas(c); return blob;
    }, `${splitName(file.name)[0]}_去背.${s.out === 'png' ? 'png' : 'jpg'}`);
  }

  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' }, h('h3', { style: { marginTop: 0 } }, '預覽（灰白格子＝透明）'), stage, info,
      h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '8px' } }, '在預覽上拖曳就是筆刷：擦掉沒去乾淨的地方，或把被誤去的部分補回來。'))));
  renderChips();
  window.addEventListener('resize', () => { if (root.isConnected && mask) draw(); });
}
