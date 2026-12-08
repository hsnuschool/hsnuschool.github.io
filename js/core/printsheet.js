// 列印排版共用：mm 換算、拼版（一張紙排多張卡）、畫布頁面轉 PDF、中文換行
import { makeCanvas, canvasToBlob, releaseCanvas } from './image.js';
import { getPDFLib } from './loader.js';

export const DPI = 300;
export const mm = v => v * DPI / 25.4;            // mm → px
export const pt = v => v * DPI / 72;              // pt → px
export const PAPERS = { a4: [210, 297], a3: [297, 420], a5: [148, 210], b5: [182, 257] };
export const FONTS = {
  sans: '"PingFang TC","Noto Sans TC","Microsoft JhengHei","Heiti TC",sans-serif',
  serif: '"Songti TC","Noto Serif TC","PMingLiU","MingLiU",serif',
  kai: '"Kaiti TC","BiauKai","DFKai-SB","Kaiti",serif',
};

// 中文逐字換行（行首避開標點）
export function wrap(g, text, maxW) {
  const out = [];
  for (const para of String(text || '').replace(/\r/g, '').split('\n')) {
    let line = '';
    for (const ch of para) {
      if (g.measureText(line + ch).width > maxW && line && !'，。、；：！？）」』》〉,.!?;:)'.includes(ch)) { out.push(line); line = ch.trim() ? ch : ''; }
      else line += ch;
    }
    out.push(line);
  }
  return out;
}
// 單行文字超出就縮小字級
export function fitFont(g, text, maxW, size, min, weight, family) {
  let s = size;
  while (s > min) { g.font = `${weight} ${s}px ${family}`; if (g.measureText(text).width <= maxW) break; s *= 0.95; }
  g.font = `${weight} ${s}px ${family}`;
  return s;
}

// 拼版：回傳紙張方向、每頁可放的位置（mm）
export function impose(cw, ch, paperKey = 'a4', { margin = 8, gap = 0 } = {}) {
  const [pw0, ph0] = PAPERS[paperKey] || PAPERS.a4;
  const fit = (pw, ph) => {
    const cols = Math.max(0, Math.floor((pw - margin * 2 + gap) / (cw + gap))), rows = Math.max(0, Math.floor((ph - margin * 2 + gap) / (ch + gap)));
    return { pw, ph, cols, rows, n: cols * rows };
  };
  const a = fit(pw0, ph0), b = fit(ph0, pw0), best = b.n > a.n ? b : a;
  if (!best.n) return { ...best, slots: [] };
  const usedW = best.cols * cw + (best.cols - 1) * gap, usedH = best.rows * ch + (best.rows - 1) * gap;
  const ox = (best.pw - usedW) / 2, oy = (best.ph - usedH) / 2, slots = [];
  for (let r = 0; r < best.rows; r++) for (let c = 0; c < best.cols; c++) slots.push({ x: ox + c * (cw + gap), y: oy + r * (ch + gap) });
  return { ...best, slots };
}

// 裁切線：在卡片四角外側畫短線
export function cropMarks(g, x, y, w, h, len = mm(3), off = mm(1)) {
  g.save(); g.strokeStyle = '#999'; g.lineWidth = 1.2;
  const L = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  for (const [cx, sx] of [[x, -1], [x + w, 1]]) for (const [cy, sy] of [[y, -1], [y + h, 1]]) {
    L(cx + sx * off, cy, cx + sx * (off + len), cy); L(cx, cy + sy * off, cx, cy + sy * (off + len));
  }
  g.restore();
}

// pages: [{ wMm, hMm, draw: async (g, Wpx, Hpx) => {} }]
export async function pagesToPdf(pages, { onProgress, isCancelled, quality = 0.92 } = {}) {
  const PDFLib = await getPDFLib(), pdf = await PDFLib.PDFDocument.create();
  for (let i = 0; i < pages.length; i++) {
    if (isCancelled && isCancelled()) throw new DOMException('取消', 'AbortError');
    const p = pages[i], W = Math.round(mm(p.wMm)), H = Math.round(mm(p.hMm));
    const c = makeCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    await p.draw(g, W, H);
    const blob = await canvasToBlob(c, 'image/jpeg', quality); releaseCanvas(c);
    const img = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const ptW = p.wMm / 25.4 * 72, ptH = p.hMm / 25.4 * 72;
    pdf.addPage([ptW, ptH]).drawImage(img, { x: 0, y: 0, width: ptW, height: ptH });
    onProgress && onProgress((i + 1) / pages.length);
    await new Promise(r => setTimeout(r, 0));
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

// 拼版裁切線：只畫在整組卡片外圍的紙張邊緣，對齊每一條裁切位置（不會畫進卡片或卡片之間）
export function sheetCropMarks(g, slots, cw, ch, { len = mm(4), off = mm(1.5) } = {}) {
  if (!slots.length) return;
  const xs = [...new Set(slots.flatMap(s => [s.x, s.x + cw]).map(v => Math.round(v * 100) / 100))];
  const ys = [...new Set(slots.flatMap(s => [s.y, s.y + ch]).map(v => Math.round(v * 100) / 100))];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  g.save(); g.strokeStyle = '#888'; g.lineWidth = 1.2;
  const L = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
  for (const x of xs) { const X = mm(x); L(X, mm(y0) - off, X, mm(y0) - off - len); L(X, mm(y1) + off, X, mm(y1) + off + len); }
  for (const y of ys) { const Y = mm(y); L(mm(x0) - off, Y, mm(x0) - off - len, Y); L(mm(x1) + off, Y, mm(x1) + off + len, Y); }
  g.restore();
}
