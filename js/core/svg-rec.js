// 記錄 Canvas 繪圖指令並輸出 SVG（文字保留為可編輯文字，供 Illustrator 開啟）
const esc = s => String(s).replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m]));
function parseColor(c) {
  c = String(c || '#000').trim();
  const m = c.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const p = m[1].split(',').map(v => parseFloat(v)); const hx = '#' + p.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); return { color: hx, alpha: p.length > 3 ? p[3] : 1 }; }
  if (/^#[0-9a-f]{8}$/i.test(c)) return { color: c.slice(0, 7), alpha: parseInt(c.slice(7), 16) / 255 };
  return { color: c, alpha: 1 };
}
const n = v => Math.round(v * 100) / 100;

export function createSvgRecorder(W, H) {
  const measure = document.createElement('canvas').getContext('2d');
  const parts = [], stack = [];
  let st = { tx: 0, ty: 0, font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1 };
  let pathRect = null, rectRun = null;
  const flush = () => { if (rectRun) { const c = parseColor(rectRun.fill); parts.push(`<path d="${rectRun.d.join('')}" fill="${c.color}"${rectRun.a * c.alpha < 1 ? ` fill-opacity="${n(rectRun.a * c.alpha)}"` : ''}/>`); rectRun = null; } };
  const ctx = {
    canvas: { width: W, height: H },
    save() { stack.push({ ...st }); }, restore() { st = stack.pop() || st; },
    translate(x, y) { st.tx += x; st.ty += y; },
    setLineDash() {}, rotate() {}, scale() {},
    beginPath() { pathRect = null; }, rect(x, y, w, h) { pathRect = [x + st.tx, y + st.ty, w, h]; }, clip() {}, closePath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {},
    fillRect(x, y, w, h) {
      const X = x + st.tx, Y = y + st.ty, d = `M${n(X)} ${n(Y)}h${n(w)}v${n(h)}h${n(-w)}z`;
      if (rectRun && rectRun.fill === st.fillStyle && rectRun.a === st.globalAlpha) rectRun.d.push(d);
      else { flush(); rectRun = { fill: st.fillStyle, a: st.globalAlpha, d: [d] }; }
    },
    strokeRect(x, y, w, h) { flush(); const c = parseColor(st.strokeStyle); parts.push(`<rect x="${n(x + st.tx)}" y="${n(y + st.ty)}" width="${n(w)}" height="${n(h)}" fill="none" stroke="${c.color}" stroke-width="${n(st.lineWidth)}"/>`); },
    measureText(t) { measure.font = st.font; return measure.measureText(t); },
    fillText(t, x, y) {
      flush();
      const f = st.font.match(/^\s*(\d{3}|bold|normal)?\s*([\d.]+)px\s+(.*)$/) || [];
      const weight = f[1] || '400', size = parseFloat(f[2] || 10), family = (f[3] || 'sans-serif').replace(/"/g, "'");
      measure.font = st.font; measure.textBaseline = 'alphabetic';
      const m = measure.measureText(t || '國'), asc = m.fontBoundingBoxAscent ?? size * 0.88, desc = m.fontBoundingBoxDescent ?? size * 0.12;
      let by = y + st.ty;
      if (st.textBaseline === 'top') by += asc; else if (st.textBaseline === 'middle') by += (asc - desc) / 2; else if (st.textBaseline === 'bottom') by -= desc;
      const anchor = { center: 'middle', right: 'end', end: 'end' }[st.textAlign] || 'start', c = parseColor(st.fillStyle), a = c.alpha * st.globalAlpha;
      parts.push(`<text x="${n(x + st.tx)}" y="${n(by)}" font-family="${esc(family)}" font-size="${n(size)}" font-weight="${weight === 'bold' ? 700 : weight}" fill="${c.color}"${a < 1 ? ` fill-opacity="${n(a)}"` : ''} text-anchor="${anchor}" xml:space="preserve">${esc(t)}</text>`);
    },
    drawImage(src, dx, dy, dw, dh) {
      flush();
      const c = document.createElement('canvas'), k = Math.min(1, 2000 / Math.max(src.width, src.height));
      c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      parts.push(`<image x="${n(dx + st.tx)}" y="${n(dy + st.ty)}" width="${n(dw)}" height="${n(dh)}" preserveAspectRatio="none"${st.globalAlpha < 1 ? ` opacity="${n(st.globalAlpha)}"` : ''} href="${c.toDataURL('image/jpeg', 0.88)}"/>`);
      c.width = c.height = 0;
    },
  };
  for (const k of ['font', 'fillStyle', 'strokeStyle', 'lineWidth', 'textAlign', 'textBaseline', 'globalAlpha', 'letterSpacing', 'imageSmoothingQuality', 'imageSmoothingEnabled'])
    Object.defineProperty(ctx, k, { get: () => st[k], set: v => { st[k] = v; } });
  ctx.toSVG = (wMm, hMm) => { flush(); return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${wMm}mm" height="${hMm}mm" viewBox="0 0 ${n(W)} ${n(H)}"><defs><clipPath id="card"><rect width="${n(W)}" height="${n(H)}"/></clipPath></defs><g clip-path="url(#card)">${parts.join('\n')}</g></svg>`; };
  return ctx;
}
