// 共用裁切框：在畫布上拖曳、縮放選取範圍（滑鼠與觸控皆可）
import { h } from './ui.js';

// img: { source, width, height }；回傳 { el, getRect(), setAspect(a|null), redraw(), setImage(img) }
export function createCropper({ aspect = null, guide = null, onChange } = {}) {
  const canvas = h('canvas', { class: 'cropper-canvas', 'aria-label': '裁切範圍，可拖曳移動或拉角落調整大小' });
  const wrap = h('div', { class: 'cropper' }, canvas);
  const g = canvas.getContext('2d');
  let img = null, scale = 1, rect = null, drag = null, ratio = aspect;

  function fitCanvas() {
    if (!img) return;
    const maxW = Math.min(wrap.clientWidth || 800, 900), maxH = Math.min(window.innerHeight * 0.6, 640);
    scale = Math.min(maxW / img.width, maxH / img.height, 1);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = Math.round(img.width * scale) + 'px';
    canvas.style.height = Math.round(img.height * scale) + 'px';
    canvas.width = Math.round(img.width * scale * dpr);
    canvas.height = Math.round(img.height * scale * dpr);
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  }
  function defaultRect() {
    const W = img.width, H = img.height;
    if (!ratio) return { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 };
    let w = W * 0.9, hh = w / ratio;
    if (hh > H * 0.9) { hh = H * 0.9; w = hh * ratio; }
    return { x: (W - w) / 2, y: (H - hh) / 2, w, h: hh };
  }
  function redraw() {
    if (!img) return;
    g.clearRect(0, 0, img.width, img.height);
    g.drawImage(img.source, 0, 0, img.width, img.height);
    const r = rect;
    g.fillStyle = 'rgba(8,16,26,.55)';
    g.beginPath(); g.rect(0, 0, img.width, img.height); g.rect(r.x, r.y + r.h, r.w, -r.h); g.fill('evenodd');
    const lw = 2 / scale;
    g.strokeStyle = '#fff'; g.lineWidth = lw; g.strokeRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1 / scale;
    for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo(r.x + r.w * i / 3, r.y); g.lineTo(r.x + r.w * i / 3, r.y + r.h); g.moveTo(r.x, r.y + r.h * i / 3); g.lineTo(r.x + r.w, r.y + r.h * i / 3); g.stroke(); }
    if (guide) guide(g, r, scale);
    const hs = 12 / scale;
    g.fillStyle = '#fff';
    for (const [cx, cy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) g.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
    onChange && onChange(getRect());
  }
  const pt = e => { const b = canvas.getBoundingClientRect(); return { x: (e.clientX - b.left) / scale, y: (e.clientY - b.top) / scale }; };
  function hit(p) {
    const r = rect, tol = 22 / scale;
    const corners = { nw: [r.x, r.y], ne: [r.x + r.w, r.y], sw: [r.x, r.y + r.h], se: [r.x + r.w, r.y + r.h] };
    for (const [k, [cx, cy]] of Object.entries(corners)) if (Math.abs(p.x - cx) < tol && Math.abs(p.y - cy) < tol) return k;
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return 'move';
    return 'new';
  }
  canvas.addEventListener('pointerdown', e => {
    if (!img) return;
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    const p = pt(e); const mode = hit(p);
    drag = { mode, p0: p, r0: { ...rect } };
    if (mode === 'new') drag = { mode: 'se', p0: p, r0: { x: p.x, y: p.y, w: 1, h: 1 } };
  });
  canvas.addEventListener('pointermove', e => {
    if (!img) return;
    const p = pt(e);
    if (!drag) { const m = hit(p); canvas.style.cursor = m === 'move' ? 'move' : m === 'new' ? 'crosshair' : (m === 'nw' || m === 'se') ? 'nwse-resize' : 'nesw-resize'; return; }
    const { mode, p0, r0 } = drag, dx = p.x - p0.x, dy = p.y - p0.y, W = img.width, H = img.height, min = Math.max(8, Math.min(W, H) * 0.02);
    let r = { ...r0 };
    if (mode === 'move') { r.x = Math.min(Math.max(0, r0.x + dx), W - r0.w); r.y = Math.min(Math.max(0, r0.y + dy), H - r0.h); }
    else {
      // 以對角為錨點縮放
      const ax = mode.includes('w') ? r0.x + r0.w : r0.x, ay = mode.includes('n') ? r0.y + r0.h : r0.y;
      let px = Math.min(Math.max(0, p.x), W), py = Math.min(Math.max(0, p.y), H);
      let w = Math.max(min, Math.abs(px - ax)), hh = Math.max(min, Math.abs(py - ay));
      if (ratio) { if (w / hh > ratio) w = hh * ratio; else hh = w / ratio; }
      const sx = mode.includes('w') ? -1 : 1, sy = mode.includes('n') ? -1 : 1;
      // 限制在圖片內
      const maxW = sx > 0 ? W - ax : ax, maxH = sy > 0 ? H - ay : ay;
      if (w > maxW) { w = maxW; if (ratio) hh = w / ratio; }
      if (hh > maxH) { hh = maxH; if (ratio) w = hh * ratio; }
      r = { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - hh, w, h: hh };
    }
    rect = r; redraw();
  });
  const end = () => { drag = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  window.addEventListener('resize', () => { if (img && wrap.isConnected) { fitCanvas(); redraw(); } });

  function getRect() { return rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) } : null; }
  return {
    el: wrap,
    getRect,
    setImage(i) { img = i; fitCanvas(); rect = defaultRect(); redraw(); },
    setAspect(a) { ratio = a; if (img) { rect = defaultRect(); redraw(); } },
    setGuide(fn) { guide = fn; redraw(); },
    setRect(r) { if (img && r) { rect = { ...r }; redraw(); } },
    redraw,
  };
}

// 依旋轉角度（90 的倍數）與翻轉，產生新的畫布
export function transformImage(img, rot = 0, flipH = false, flipV = false) {
  const r = ((rot % 360) + 360) % 360;
  const swap = r === 90 || r === 270;
  const c = document.createElement('canvas');
  c.width = swap ? img.height : img.width; c.height = swap ? img.width : img.height;
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.scale(flipH ? -1 : 1, flipV ? -1 : 1); // 先翻轉再旋轉，翻轉方向永遠以畫面為準
  g.rotate(r * Math.PI / 180 * ((flipH ? -1 : 1) * (flipV ? -1 : 1)));
  g.drawImage(img.source || img, -img.width / 2, -img.height / 2);
  return { source: c, width: c.width, height: c.height, close: () => { c.width = 0; } };
}

// 任意角度旋轉：畫布會放大以容納整張圖，空白處填入 bg（null = 透明）
export function rotateAny(img, deg, bg = '#ffffff') {
  const a = deg * Math.PI / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const W = Math.ceil(img.width * cos + img.height * sin), H = Math.ceil(img.width * sin + img.height * cos);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
  g.imageSmoothingQuality = 'high';
  g.translate(W / 2, H / 2); g.rotate(a);
  g.drawImage(img.source || img, -img.width / 2, -img.height / 2);
  return { source: c, width: W, height: H, close: () => { c.width = 0; } };
}

// 旋轉後「不含空白角落」的最大矩形（置中），回傳在旋轉後畫布中的位置
export function maxInnerRect(w, h, deg, W, H) {
  const a = Math.abs(deg * Math.PI / 180) % Math.PI;
  const ang = a > Math.PI / 2 ? Math.PI - a : a;
  const sin = Math.sin(ang), cos = Math.cos(ang);
  const long = Math.max(w, h), short = Math.min(w, h);
  let wr, hr;
  if (short <= 2 * sin * cos * long || Math.abs(sin - cos) < 1e-10) {
    const x = 0.5 * short;
    [wr, hr] = w >= h ? [x / sin, x / cos] : [x / cos, x / sin];
  } else {
    const cos2 = cos * cos - sin * sin;
    wr = (w * cos - h * sin) / cos2; hr = (h * cos - w * sin) / cos2;
  }
  return { x: (W - wr) / 2, y: (H - hr) / 2, w: wr, h: hr };
}
