// 拼貼版型計算（只用圖片長寬比，不需要圖片本身）
// 每個版型回傳 { W, H, cells: [{ i, x, y, w, h, capH, crop }] }；crop=true 代表格子形狀固定（可裁切、可調整構圖）

// 等高排列（Justified）：每列高度一致、填滿寬度，作品不裁切
export function justified(asps, { W, top, bottom, side, gap, capH, H = null, target = null }) {
  const inner = W - side * 2;
  const build = h0 => {
    const rows = []; let cur = [], sum = 0;
    asps.forEach((a, i) => {
      cur.push(i); sum += a;
      if (sum * h0 + gap * (cur.length - 1) >= inner) { rows.push({ idx: cur, h: (inner - gap * (cur.length - 1)) / sum, full: true }); cur = []; sum = 0; }
    });
    if (cur.length) rows.push({ idx: cur, h: Math.min(h0, (inner - gap * (cur.length - 1)) / sum), full: false });
    const total = rows.reduce((t, r) => t + r.h + capH, 0) + gap * (rows.length - 1);
    return { rows, total };
  };
  let res;
  if (H) {
    const avail = H - top - bottom;
    let lo = 10, hi = avail, best = build(lo);
    for (let k = 0; k < 28; k++) { const mid = (lo + hi) / 2, r = build(mid); if (r.total <= avail) { best = r; lo = mid; } else hi = mid; }
    res = best;
    if (res.total > avail) { const f = avail / res.total; res.rows.forEach(r => { r.h *= f; }); res.total = avail; }
  } else res = build(target || inner / 3.2);
  const realH = H || Math.round(top + res.total + bottom);
  let y = top + (H ? (H - top - bottom - res.total) / 2 : 0);
  const cells = [];
  for (const r of res.rows) {
    const rowW = r.idx.reduce((t, i) => t + asps[i] * r.h, 0) + gap * (r.idx.length - 1);
    let x = side + (inner - rowW) / 2;
    for (const i of r.idx) { const w = asps[i] * r.h; cells.push({ i, x, y, w, h: r.h, capH, crop: false }); x += w + gap; }
    y += r.h + capH + gap;
  }
  return { W, H: realH, cells };
}

// 瀑布流（Masonry）：欄寬一致，依比例往最短的一欄放
export function masonry(asps, { W, top, bottom, side, gap, capH, H = null, cols = 0 }) {
  const inner = W - side * 2;
  const run = c => {
    const colW = (inner - gap * (c - 1)) / c, heights = Array(c).fill(0), cells = [];
    asps.forEach((a, i) => {
      const k = heights.indexOf(Math.min(...heights)), h = colW / a;
      cells.push({ i, x: k * (colW + gap), y: heights[k], w: colW, h, capH, crop: false });
      heights[k] += h + capH + gap;
    });
    return { cells, total: Math.max(...heights) - gap, colW };
  };
  let best;
  if (cols) best = run(cols);
  else {
    const avail = H ? H - top - bottom : null;
    for (let c = 2; c <= Math.min(8, Math.max(2, asps.length)); c++) {
      const r = run(c);
      const f = avail ? Math.min(1, avail / r.total) : 1, score = avail ? r.colW * f : -Math.abs(r.total / inner - 1.3);
      if (!best || score > best.score) best = { ...r, score };
    }
  }
  const avail = H ? H - top - bottom : best.total;
  const f = Math.min(1, avail / best.total);
  const usedW = inner * f, ox = side + (inner - usedW) / 2, oy = top + (H ? (avail - best.total * f) / 2 : 0);
  const cells = best.cells.map(c => ({ ...c, x: ox + c.x * f, y: oy + c.y * f, w: c.w * f, h: c.h * f, capH: c.capH * f }));
  return { W, H: H || Math.round(top + best.total + bottom), cells };
}

// 整齊網格：固定畫布時自動找出讓圖片最大的欄數
export function grid(asps, { W, top, bottom, side, gap, capH, H = null, cols = 0, cellAspect = 1 }) {
  const n = asps.length, inner = W - side * 2;
  const shape = c => { const r = Math.ceil(n / c), cw = (inner - gap * (c - 1)) / c; const ch = H ? (H - top - bottom - gap * (r - 1)) / r - capH : cw / cellAspect; return { r, cw, ch }; };
  let c = cols;
  if (!c) {
    if (H) { let bestA = -1; for (let k = 1; k <= Math.min(n, 12); k++) { const { cw, ch } = shape(k); if (ch <= 0) continue; const w = Math.min(cw, ch * cellAspect), a = w * w / cellAspect; if (a > bestA) { bestA = a; c = k; } } }
    else c = Math.ceil(Math.sqrt(n));
  }
  c = Math.max(1, c || 1);
  let { r, cw, ch } = shape(c);
  if (H) { // 依格子比例收斂，讓格子不會過度拉長
    const w = Math.min(cw, ch * cellAspect), h = w / cellAspect; cw = w; ch = h;
  }
  const gridW = c * cw + gap * (c - 1), gridH = r * (ch + capH) + gap * (r - 1);
  const ox = side + (inner - gridW) / 2, oy = top + (H ? (H - top - bottom - gridH) / 2 : 0);
  const cells = asps.map((_, i) => {
    const row = Math.floor(i / c), inRow = row === r - 1 ? n - row * c : c, rowOff = (c - inRow) * (cw + gap) / 2;
    return { i, x: ox + rowOff + (i % c) * (cw + gap), y: oy + row * (ch + capH + gap), w: cw, h: ch, capH, crop: true };
  });
  return { W, H: H || Math.round(top + gridH + bottom), cells };
}

// 一大多小：第一張為主視覺，其餘排在旁邊（橫式畫布）或下方（直式畫布）
export function feature(asps, opt) {
  const { W, top, bottom, side, gap, capH } = opt;
  const H = opt.H || Math.round(W * 0.75);
  const n = asps.length, inner = W - side * 2, availH = H - top - bottom;
  if (n === 1) return grid(asps, { ...opt, H, cols: 1, cellAspect: asps[0] });
  const land = W >= H;
  const cells = [];
  if (land) {
    const bigW = (inner - gap) * 0.6, rest = grid(asps.slice(1), { W: inner - bigW - gap, top: 0, bottom: 0, side: 0, gap, capH, H: availH, cellAspect: 1 });
    cells.push({ i: 0, x: side, y: top, w: bigW, h: availH - capH, capH, crop: true });
    rest.cells.forEach(c => cells.push({ ...c, i: c.i + 1, x: c.x + side + bigW + gap, y: c.y + top }));
  } else {
    const bigH = (availH - gap) * 0.58, rest = grid(asps.slice(1), { W: inner, top: 0, bottom: 0, side: 0, gap, capH, H: availH - bigH - gap, cellAspect: 1 });
    cells.push({ i: 0, x: side, y: top, w: inner, h: bigH - capH, capH, crop: true });
    rest.cells.forEach(c => cells.push({ ...c, i: c.i + 1, x: c.x + side, y: c.y + top + bigH + gap }));
  }
  return { W, H, cells };
}

// 長圖拼接
export function long(asps, { dir = 'v', gap, side = 1600 }) {
  let pos = 0;
  const cells = asps.map((a, i) => { const len = dir === 'v' ? side / a : side * a; const c = dir === 'v' ? { i, x: 0, y: pos, w: side, h: len } : { i, x: pos, y: 0, w: len, h: side }; pos += len + gap; return { ...c, capH: 0, crop: false }; });
  const total = pos - gap;
  return dir === 'v' ? { W: side, H: Math.round(total), cells } : { W: Math.round(total), H: side, cells };
}

// 中文斷行（逐字），回傳行陣列
export function wrapText(g, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const ch of para) {
      if (g.measureText(line + ch).width > maxW && line && !'，。、；：！？）」』》〉,.!?;:)'.includes(ch)) { out.push(line); line = ch.trim() ? ch : ''; }
      else line += ch;
    }
    out.push(line);
  }
  return out;
}
