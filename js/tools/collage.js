// 圖片拼貼與作品排版：即時預覽、在預覽上拖曳換位置，確定後再輸出
// 模式：網格拼貼（一張圖）、作品縮圖總覽（多頁 PDF）、長圖拼接
import { h, toolHeader, field, segmented, select, numberInput, checkbox, splitName, sanitizeName, toast } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { getPDFLib } from '../core/loader.js';

const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
const PAPER = { a4p: [2480, 3508], a4l: [3508, 2480], a3p: [3508, 4961], a3l: [4961, 3508] }; // 300 DPI

// ── 版面計算（只用尺寸，不需要圖片本身） ──
export function gridLayout(n, W, H, cols, rows, o) {
  const gap = o.gap, titleH = o.title ? Math.round(W * 0.05) : 0;
  const cellW = (W - gap * (cols + 1)) / cols;
  const capH = o.captions ? Math.round(Math.max(18, cellW * 0.075)) : 0;
  const cellH = H ? (H - titleH - gap * (rows + 1)) / rows - capH : (o.aspect === 'orig' ? cellW : cellW / Number(o.aspect));
  const realH = H || Math.round(titleH + gap * (rows + 1) + rows * (cellH + capH));
  const cells = Array.from({ length: n }, (_, i) => {
    const cx = i % cols, cy = Math.floor(i / cols);
    return { x: gap + cx * (cellW + gap), y: titleH + gap + cy * (cellH + capH + gap), w: cellW, h: cellH, capH };
  });
  return { W, H: realH, titleH, cells };
}
export function longLayout(dims, o) {
  const v = o.dir === 'v', gap = o.gap;
  const side = Math.min(v ? 1600 : 1400, Math.max(...dims.map(d => (v ? d[0] : d[1]))));
  const lens = dims.map(([w, hh]) => Math.round(v ? hh * side / w : w * side / hh));
  let pos = 0;
  const cells = lens.map(len => { const c = v ? { x: 0, y: pos, w: side, h: len, capH: 0 } : { x: pos, y: 0, w: len, h: side, capH: 0 }; pos += len + gap; return c; });
  const total = pos - gap;
  return { W: v ? side : total, H: v ? total : side, titleH: 0, cells, long: true };
}

function drawFit(g, src, sw, sh, c, fit) {
  const s = fit === 'cover' ? Math.max(c.w / sw, c.h / sh) : Math.min(c.w / sw, c.h / sh);
  const dw = sw * s, dh = sh * s;
  g.save(); g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip();
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, c.x + (c.w - dw) / 2, c.y + (c.h - dh) / 2, dw, dh);
  g.restore();
}
function inkFor(bg) { const n = parseInt(bg.slice(1), 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 140 ? '#222' : '#eee'; }
function caption(g, text, c, ink) {
  const size = Math.round(c.capH * 0.62);
  g.fillStyle = ink; g.font = `500 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'top';
  let t = text; while (g.measureText(t).width > c.w * 0.96 && t.length > 1) t = t.slice(0, -1);
  if (t !== text) t = t.slice(0, -1) + '…';
  g.fillText(t, c.x + c.w / 2, c.y + c.h + c.capH * 0.18);
}

// 依版面把圖片畫到畫布上；scale 用於預覽縮小；getImg(i) 回傳 { source, width, height }
export async function paint(layout, files, getImg, o, scale = 1, title = o.title) {
  const c = makeCanvas(layout.W * scale, layout.H * scale), g = c.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = o.bg; g.fillRect(0, 0, layout.W, layout.H);
  const ink = inkFor(o.bg);
  if (layout.titleH && title) { g.fillStyle = ink; g.font = `700 ${Math.round(layout.titleH * 0.55)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(title, layout.W / 2, layout.titleH / 2 + o.gap / 2); }
  for (let i = 0; i < files.length; i++) {
    const cell = layout.cells[i]; if (!cell) break;
    const img = await getImg(i);
    if (layout.long) g.drawImage(img.source, cell.x, cell.y, cell.w, cell.h);
    else drawFit(g, img.source, img.source.width || img.width, img.source.height || img.height, cell, o.aspect === 'orig' ? 'contain' : o.fit);
    if (img.close && !img.keep) img.close();
    if (cell.capH) caption(g, splitName(files[i].name)[0], cell, ink);
  }
  return c;
}

export function render(root, t) {
  const s = { mode: 'grid', cols: 0, gap: 24, bg: '#ffffff', fit: 'contain', aspect: '1', captions: true, title: '', width: 3000, paper: 'a4p', perPage: '3x4', dir: 'v' };
  let order = [];              // 目前的排列順序（File）
  const thumbs = new Map();    // File → { source(縮圖), width, height（原圖尺寸）, keep }
  let page = 0, pages = 1, lastLayouts = [];

  root.append(toolHeader(t, { extra: '把多張圖片拼成一張、排成作品縮圖總覽（多頁 PDF），或把截圖接成長圖。右側會即時預覽，可直接在預覽圖上拖曳交換位置，確定後再輸出。' }));

  // ── 設定 ──
  const rerender = () => schedule();
  const gridBox = h('div', { class: 'fields' },
    field('欄數（0 = 自動）', numberInput(s.cols, { min: 0, max: 12 }, v => { s.cols = Math.max(0, v | 0); rerender(); })),
    field('輸出寬度（像素）', select([[1600, '1600（社群貼文）'], [3000, '3000（高畫質）'], [4961, '4961（A3 300DPI 寬）']], s.width, v => { s.width = +v; rerender(); })),
    field('格子比例', select([['1', '正方形'], ['0.75', '直式 3:4'], ['1.333', '橫式 4:3'], ['orig', '依圖片原比例（不裁切）']], s.aspect, v => { s.aspect = v; rerender(); })),
    field('擺放方式', select([['contain', '完整顯示（留白）'], ['cover', '填滿格子（裁切邊緣）']], s.fit, v => { s.fit = v; rerender(); })));
  const sheetBox = h('div', { class: 'fields hidden' },
    field('紙張', select([['a4p', 'A4 直式'], ['a4l', 'A4 橫式'], ['a3p', 'A3 直式'], ['a3l', 'A3 橫式']], s.paper, v => { s.paper = v; rerender(); })),
    field('每頁排列', select([['2x2', '2 欄 × 2 列（4 張）'], ['2x3', '2 欄 × 3 列（6 張）'], ['3x3', '3 欄 × 3 列（9 張）'], ['3x4', '3 欄 × 4 列（12 張）'], ['4x5', '4 欄 × 5 列（20 張）']], s.perPage, v => { s.perPage = v; page = 0; rerender(); })),
    field('擺放方式', select([['contain', '完整顯示（留白）'], ['cover', '填滿格子（裁切邊緣）']], s.fit, v => { s.fit = v; rerender(); })));
  const longBox = h('div', { class: 'fields hidden' },
    h('div', { class: 'field' }, h('span', {}, '方向'), segmented([['v', '直向（上下接）'], ['h', '橫向（左右接）']], s.dir, v => { s.dir = v; rerender(); })));
  let titleT;
  const common = h('div', { class: 'fields', style: { marginTop: '12px' } },
    field('間距（像素）', numberInput(s.gap, { min: 0, max: 200 }, v => { s.gap = Math.max(0, v | 0); rerender(); })),
    field('背景顏色', h('input', { type: 'color', value: s.bg, oninput: e => { s.bg = e.target.value; rerender(); } })),
    field('標題（選填，顯示在最上方）', h('input', { type: 'text', placeholder: '例如：115 級美術班班展作品', oninput: e => { s.title = e.target.value; clearTimeout(titleT); titleT = setTimeout(rerender, 300); } }), { wide: true }),
    h('div', { class: 'field wide' }, checkbox('在圖片下方顯示檔名（作品名稱）', s.captions, v => { s.captions = v; rerender(); })));
  const settings = h('div', { class: 'panel' },
    segmented([['grid', '網格拼貼'], ['sheet', '作品總覽 PDF'], ['long', '長圖拼接']], s.mode, v => { s.mode = v; page = 0; gridBox.classList.toggle('hidden', v !== 'grid'); sheetBox.classList.toggle('hidden', v !== 'sheet'); longBox.classList.toggle('hidden', v !== 'long'); rerender(); }),
    h('div', { style: { marginTop: '14px' } }, gridBox, sheetBox, longBox), common);

  // ── 預覽 ──
  const pv = h('canvas', { class: 'collage-preview', 'aria-label': '排版預覽，可拖曳圖片交換位置' });
  const pvEmpty = h('p', { class: 'muted', style: { padding: '40px 10px', textAlign: 'center' } }, '加入圖片後，這裡會即時顯示排版結果');
  const pvInfo = h('div', { class: 'muted', style: { fontSize: '.82rem' } });
  const pager = h('div', { class: 'row hidden', style: { justifyContent: 'center' } },
    h('button', { class: 'btn small', onclick: () => { if (page > 0) { page--; schedule(); } } }, '‹ 上一頁'),
    h('span', { class: 'pg' }, ''),
    h('button', { class: 'btn small', onclick: () => { if (page < pages - 1) { page++; schedule(); } } }, '下一頁 ›'));
  const pvBox = h('div', { class: 'collage-stage' }, pvEmpty, pv);
  const previewPanel = h('div', { class: 'panel', style: { position: 'sticky', top: '76px' } },
    h('h3', {}, '即時預覽'), pvBox, pager, pvInfo,
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '8px' } }, '在預覽圖上按住一張圖片，拖到另一張的位置放開，兩張就會交換。也可以用下方清單的 ↑ ↓ 調整。'));

  async function getThumb(f) {
    if (thumbs.has(f)) return thumbs.get(f);
    const im = await decodeImage(f);
    const sc = Math.min(1, 640 / Math.max(im.width, im.height));
    const c = makeCanvas(im.width * sc, im.height * sc); c.getContext('2d').drawImage(im.source, 0, 0, c.width, c.height);
    const th = { source: c, width: im.width, height: im.height, keep: true };
    im.close(); thumbs.set(f, th); return th;
  }
  function computeLayouts(dims) {
    if (s.mode === 'grid') { const cols = s.cols || Math.ceil(Math.sqrt(dims.length)); return [gridLayout(dims.length, s.width, null, cols, Math.ceil(dims.length / cols), s)]; }
    if (s.mode === 'sheet') {
      const [cols, rows] = s.perPage.split('x').map(Number), per = cols * rows, [W, H] = PAPER[s.paper];
      const out = [];
      for (let p = 0; p * per < dims.length; p++) out.push({ ...gridLayout(Math.min(per, dims.length - p * per), W, H, cols, rows, { ...s, title: p === 0 ? s.title : '' }), start: p * per });
      return out.length ? out : [gridLayout(0, W, H, cols, rows, s)];
    }
    return [longLayout(dims, s)];
  }

  let pending = 0, drawing = false, dragFrom = null, hoverTo = null, pvScale = 1;
  function schedule() { clearTimeout(pending); pending = setTimeout(drawPreview, 60); }
  async function drawPreview() {
    if (drawing) { schedule(); return; }
    drawing = true;
    try {
      if (!order.length) { pv.classList.add('hidden'); pvEmpty.classList.remove('hidden'); pager.classList.add('hidden'); pvInfo.textContent = ''; return; }
      pv.classList.remove('hidden'); pvEmpty.classList.add('hidden');
      const ths = [];
      for (const f of order) ths.push(await getThumb(f));
      lastLayouts = computeLayouts(ths.map(x => [x.width, x.height]));
      pages = lastLayouts.length; page = Math.min(page, pages - 1);
      const L = lastLayouts[page], start = L.start || 0, files = order.slice(start, start + L.cells.length);
      if (s.mode === 'long' && L.H > 32000 || L.W > 32000) { pvInfo.textContent = '⚠ 拼接後太長（超過 32000 像素），請減少圖片數量'; }
      const boxW = Math.max(200, pvBox.clientWidth - 2), maxH = Math.max(320, window.innerHeight * 0.62);
      pvScale = Math.min(boxW / L.W, maxH / L.H, 1);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const c = await paint(L, files, i => ths[start + i], s, pvScale * dpr, L.titleH ? (page === 0 ? s.title : '') : '');
      pv.width = c.width; pv.height = c.height;
      pv.style.width = Math.round(L.W * pvScale) + 'px'; pv.style.height = Math.round(L.H * pvScale) + 'px';
      const g = pv.getContext('2d'); g.drawImage(c, 0, 0); releaseCanvas(c);
      // 拖曳中的提示框
      if (dragFrom != null) {
        g.save(); g.scale(pvScale * dpr, pvScale * dpr); g.lineWidth = 6 / pvScale;
        const a = L.cells[dragFrom - start]; if (a) { g.strokeStyle = '#1f7fd1'; g.strokeRect(a.x, a.y, a.w, a.h); }
        const b = hoverTo != null ? L.cells[hoverTo - start] : null; if (b && hoverTo !== dragFrom) { g.setLineDash([16 / pvScale, 10 / pvScale]); g.strokeStyle = '#d99a00'; g.strokeRect(b.x, b.y, b.w, b.h); }
        g.restore();
      }
      pager.classList.toggle('hidden', pages < 2); pager.querySelector('.pg').textContent = `第 ${page + 1}／${pages} 頁`;
      if (!pvInfo.textContent.startsWith('⚠')) pvInfo.textContent = `${order.length} 張圖片・輸出 ${Math.round(L.W)} × ${Math.round(L.H)} px` + (s.mode === 'sheet' ? `・共 ${pages} 頁 PDF` : '');
      else if (!(L.H > 32000 || L.W > 32000)) pvInfo.textContent = '';
    } catch (e) { console.error(e); pvInfo.textContent = '預覽失敗：' + e.message; }
    finally { drawing = false; }
  }
  const hitIndex = e => {
    const L = lastLayouts[page]; if (!L) return null;
    const b = pv.getBoundingClientRect();
    const x = (e.clientX - b.left) / pvScale, y = (e.clientY - b.top) / pvScale;
    const i = L.cells.findIndex(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h + (c.capH || 0));
    return i < 0 ? null : (L.start || 0) + i;
  };
  pv.addEventListener('pointerdown', e => { const i = hitIndex(e); if (i == null) return; e.preventDefault(); pv.setPointerCapture(e.pointerId); dragFrom = i; hoverTo = i; schedule(); });
  pv.addEventListener('pointermove', e => { if (dragFrom == null) { pv.style.cursor = hitIndex(e) != null ? 'grab' : 'default'; return; } const i = hitIndex(e); if (i !== hoverTo) { hoverTo = i; schedule(); } });
  const endDrag = () => {
    if (dragFrom == null) return;
    const a = dragFrom, b = hoverTo; dragFrom = hoverTo = null;
    if (b != null && a !== b) { [order[a], order[b]] = [order[b], order[a]]; batch.setOrder(order.slice()); toast(`已交換第 ${a + 1} 張與第 ${b + 1} 張`); }
    schedule();
  };
  pv.addEventListener('pointerup', endDrag); pv.addEventListener('pointercancel', () => { dragFrom = hoverTo = null; schedule(); });
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });

  // ── 檔案清單與輸出 ──
  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '選擇多張圖片，用 ↑ ↓ 或在預覽圖上拖曳調整順序', sortable: true, naming: false, startLabel: '確定，產生檔案',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    onChange: files => { order = files.slice(); for (const k of [...thumbs.keys()]) if (!files.includes(k)) { releaseCanvas(thumbs.get(k).source); thumbs.delete(k); } schedule(); },
    validate: files => (files.length < 2 && s.mode !== 'sheet' ? '請至少加入兩張圖片' : ''),
    combine: async (files, ctx) => {
      const base = sanitizeName(s.title || { grid: '拼貼', sheet: '作品總覽', long: '長圖' }[s.mode]);
      const dims = [];
      for (const f of files) { const th = await getThumb(f); dims.push([th.width, th.height]); }
      const layouts = computeLayouts(dims);
      if (s.mode === 'long' && (layouts[0].H > 32000 || layouts[0].W > 32000)) throw new Error('拼接後太長（超過 32000 像素），請減少圖片數量');
      const full = async i => decodeImage(files[i]);
      if (s.mode !== 'sheet') {
        const c = await paint(layouts[0], files, async i => { const im = await full(i); ctx.itemProgress(i, 1); ctx.progress((i + 1) / files.length); return im; }, s);
        const blob = await canvasToBlob(c, 'image/jpeg', 0.92); releaseCanvas(c);
        return [{ name: base + '.jpg', blob }];
      }
      const PDFLib = await getPDFLib(), pdf = await PDFLib.PDFDocument.create();
      for (let p = 0; p < layouts.length; p++) {
        if (ctx.isCancelled()) throw new DOMException('取消', 'AbortError');
        const L = layouts[p], start = L.start;
        const c = await paint(L, files.slice(start, start + L.cells.length), async i => { const im = await full(start + i); ctx.itemProgress(start + i, 1); return im; }, s, 1, p === 0 ? s.title : '');
        const blob = await canvasToBlob(c, 'image/jpeg', 0.88); releaseCanvas(c);
        const jpg = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const ptW = L.W / 300 * 72, ptH = L.H / 300 * 72;
        pdf.addPage([ptW, ptH]).drawImage(jpg, { x: 0, y: 0, width: ptW, height: ptH });
        ctx.progress((p + 1) / layouts.length);
      }
      return [{ name: base + '.pdf', blob: new Blob([await pdf.save()], { type: 'application/pdf' }) }];
    },
  });

  root.append(h('div', { class: 'layout-2 collage-layout' }, h('div', {}, settings, h('div', { class: 'panel' }, batch.el)), previewPanel));
  drawPreview();
}
