// 照片美膚演算法（非 AI）：膚色遮罩＋引導濾波磨皮＋保留紋理＋提亮／膚色＋去痘修補

// 方塊模糊（單通道，O(N)）
export function boxBlur(src, w, h, r, out = new Float32Array(w * h), tmp = new Float32Array(w * h)) {
  if (r < 1) { out.set(src); return out; }
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w; let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / d;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / d;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// 膚色機率（YCbCr，邊界柔和）
export function skinMask(data, w, h, blurR) {
  const n = w * h, m = new Float32Array(n);
  const soft = (v, lo, hi, f) => (v < lo - f || v > hi + f ? 0 : v < lo ? (v - lo + f) / f : v > hi ? (hi + f - v) / f : 1);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    m[p] = soft(cb, 80, 125, 8) * soft(cr, 134, 172, 8) * soft(y, 45, 250, 25);
  }
  return blurR ? boxBlur(boxBlur(m, w, h, blurR), w, h, blurR) : m;
}

// 自導引濾波：邊緣保留的平滑
function guided(I, w, h, r, eps) {
  const n = w * h, mI = boxBlur(I, w, h, r), II = new Float32Array(n);
  for (let p = 0; p < n; p++) II[p] = I[p] * I[p];
  const mII = boxBlur(II, w, h, r), a = II, b = new Float32Array(n);
  for (let p = 0; p < n; p++) { const v = mII[p] - mI[p] * mI[p], ap = v / (v + eps); a[p] = ap; b[p] = mI[p] - ap * mI[p]; }
  const ma = boxBlur(a, w, h, r), mb = boxBlur(b, w, h, r), out = mI;
  for (let p = 0; p < n; p++) out[p] = ma[p] * I[p] + mb[p];
  return out;
}

// 去痘：用周圍皮膚以正規化卷積填補圓形區域
function healSpot(data, w, h, cx, cy, rad) {
  const R = Math.ceil(rad * 2.2), x0 = Math.max(0, Math.floor(cx - R)), y0 = Math.max(0, Math.floor(cy - R)), x1 = Math.min(w, Math.ceil(cx + R)), y1 = Math.min(h, Math.ceil(cy + R));
  const ww = x1 - x0, hh = y1 - y0; if (ww < 3 || hh < 3) return;
  const n = ww * hh, wt = new Float32Array(n), ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
    const p = y * ww + x, i = ((y + y0) * w + x + x0) * 4, inside = Math.hypot(x + x0 - cx, y + y0 - cy) <= rad * 1.05;
    const v = inside ? 0 : 1; wt[p] = v; ch[0][p] = data[i] * v; ch[1][p] = data[i + 1] * v; ch[2][p] = data[i + 2] * v;
  }
  const br = Math.max(2, Math.round(rad * 0.7));
  const blur = a => boxBlur(boxBlur(boxBlur(a, ww, hh, br), ww, hh, br), ww, hh, br);
  const bw = blur(wt), bc = ch.map(blur);
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
    const d = Math.hypot(x + x0 - cx, y + y0 - cy); if (d > rad * 1.25) continue;
    const t = d <= rad ? 1 : 1 - (d - rad) / (rad * 0.25), p = y * ww + x, i = ((y + y0) * w + x + x0) * 4, k = bw[p] > 1e-4 ? 1 / bw[p] : 0;
    if (!k) continue;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * (1 - t) + bc[c][p] * k * t;
  }
}

// 主處理：opts = { smooth 0–100, texture 0–100, bright 0–100, tone -50..50, warm -50..50, whole bool, strokes, spots }
// opts.frame = { x, y, W, H }：img 是整張圖（W×H，可能已縮放）中從 (x, y) 開始的裁切區，用於放大檢視
export function beautify(img, opts) {
  const { width: w, height: h, data } = img, n = w * h;
  const fr = opts.frame || { x: 0, y: 0, W: w, H: h }, base = Math.min(fr.W, fr.H);
  const out = new Uint8ClampedArray(data);
  // 遮罩：auto 自動膚色、manual 只修塗抹處、whole 整張
  const area = opts.area || (opts.whole ? 'whole' : 'auto');
  let mask;
  if (area === 'whole') mask = new Float32Array(n).fill(1);
  else if (area === 'manual') mask = new Float32Array(n);
  else mask = skinMask(data, w, h, Math.max(1, Math.round(base * 0.006)));
  for (const st of opts.strokes || []) {
    const r = st.r * fr.W, r2 = r * r;
    for (const [nx, ny] of st.pts) {
      const cx = nx * fr.W - fr.x, cy = ny * fr.H - fr.y;
      if (cx < -r || cy < -r || cx > w + r || cy > h + r) continue;
      const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(w - 1, Math.ceil(cx + r)), ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(h - 1, Math.ceil(cy + r));
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) { const dd = (x - cx) ** 2 + (y - cy) ** 2; if (dd <= r2) { const f = 1 - Math.sqrt(dd) / r * 0.3; const p = y * w + x; mask[p] = st.add ? Math.max(mask[p], f) : Math.min(mask[p], 1 - f); } }
    }
  }
  const amount = (opts.smooth || 0) / 100;
  if (amount > 0) {
    const r = Math.max(2, Math.round(base * (0.004 + amount * 0.012))), eps = ((0.04 + amount * 0.16) * 255) ** 2;
    const keep = (opts.texture ?? 30) / 100;
    for (let c = 0; c < 3; c++) {
      const I = new Float32Array(n); for (let p = 0; p < n; p++) I[p] = data[p * 4 + c];
      const S = guided(I, w, h, r, eps);
      for (let p = 0; p < n; p++) {
        const m = mask[p] * Math.min(1, amount * 1.4); if (m <= 0.002) continue;
        const sm = S[p] + (I[p] - S[p]) * keep;
        out[p * 4 + c] = I[p] + (sm - I[p]) * m;
      }
    }
  }
  // 提亮與膚色（只作用在遮罩內）
  const br = (opts.bright || 0) / 100, tone = (opts.tone || 0) / 50, warm = (opts.warm || 0) / 50;
  if (br || tone || warm) {
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const m = mask[p]; if (m <= 0.002) continue;
      let r = out[i], g = out[i + 1], b = out[i + 2];
      if (br) { const k = br * 0.35 * m; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
      if (tone > 0) { const k = tone * 0.12 * m, gray = (r + g + b) / 3; r += (gray - r) * k; g += (gray - g) * k * 0.5; b += (gray - b) * k + 4 * tone * m; } // 白皙：降低黃紅
      if (tone < 0) { const k = -tone * m; r += 10 * k; g -= 2 * k; b += 1 * k; } // 紅潤
      if (warm) { r += 8 * warm * m; b -= 8 * warm * m; }
      out[i] = r; out[i + 1] = g; out[i + 2] = b;
    }
  }
  for (const sp of opts.spots || []) {
    const cx = sp.x * fr.W - fr.x, cy = sp.y * fr.H - fr.y, rr = Math.max(2, sp.r * fr.W);
    if (cx > -rr * 3 && cy > -rr * 3 && cx < w + rr * 3 && cy < h + rr * 3) healSpot(out, w, h, cx, cy, rr);
  }
  // 整張照片的亮度、對比、飽和度
  const gb = (opts.gBright || 0) * 1.2, gc = 1 + (opts.gContrast || 0) / 100, gs = 1 + (opts.gSat || 0) / 100;
  if (gb || gc !== 1 || gs !== 1) {
    for (let i = 0; i < out.length; i += 4) {
      let r = out[i], g = out[i + 1], b = out[i + 2];
      r = (r - 128) * gc + 128 + gb; g = (g - 128) * gc + 128 + gb; b = (b - 128) * gc + 128 + gb;
      if (gs !== 1) { const l = 0.299 * r + 0.587 * g + 0.114 * b; r = l + (r - l) * gs; g = l + (g - l) * gs; b = l + (b - l) * gs; }
      out[i] = r; out[i + 1] = g; out[i + 2] = b;
    }
  }
  return { out, mask };
}
