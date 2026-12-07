// 圖片拼貼與作品排版：網格拼貼、作品縮圖總覽（多頁 PDF）、長圖拼接
import { h, toolHeader, field, segmented, select, numberInput, checkbox, splitName, sanitizeName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { getPDFLib } from '../core/loader.js';

const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
const PAPER = { a4p: [2480, 3508], a4l: [3508, 2480], a3p: [3508, 4961], a3l: [4961, 3508] }; // 300 DPI

function drawFit(g, img, x, y, w, hh, fit) {
  const s = fit === 'cover' ? Math.max(w / img.width, hh / img.height) : Math.min(w / img.width, hh / img.height);
  const dw = img.width * s, dh = img.height * s;
  g.save(); g.beginPath(); g.rect(x, y, w, hh); g.clip();
  g.imageSmoothingQuality = 'high';
  g.drawImage(img.source, x + (w - dw) / 2, y + (hh - dh) / 2, dw, dh);
  g.restore();
}
function caption(g, text, x, y, w, size, color) {
  g.fillStyle = color; g.font = `500 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'top';
  let t = text; while (g.measureText(t).width > w * 0.96 && t.length > 1) t = t.slice(0, -1);
  if (t !== text) t = t.slice(0, -1) + '…';
  g.fillText(t, x + w / 2, y);
}

export function render(root, t) {
  const s = { mode: 'grid', cols: 0, gap: 24, bg: '#ffffff', fit: 'contain', aspect: '1', captions: true, title: '', width: 3000, paper: 'a4p', perPage: '3x4', dir: 'v', out: 'jpg' };
  root.append(toolHeader(t, { extra: '把多張圖片拼成一張、排成作品縮圖總覽（可多頁 PDF 列印），或把截圖接成長圖。清單順序就是排列順序。' }));

  const gridBox = h('div', { class: 'fields' },
    field('欄數（0 = 自動）', numberInput(s.cols, { min: 0, max: 12 }, v => { s.cols = Math.max(0, v | 0); })),
    field('輸出寬度（像素）', select([[1600, '1600（社群貼文）'], [3000, '3000（高畫質）'], [4961, '4961（A3 300DPI 寬）']], s.width, v => { s.width = +v; })),
    field('格子比例', select([['1', '正方形'], ['0.75', '直式 3:4'], ['1.333', '橫式 4:3'], ['orig', '依圖片原比例（不裁切）']], s.aspect, v => { s.aspect = v; })),
    field('擺放方式', select([['contain', '完整顯示（留白）'], ['cover', '填滿格子（裁切邊緣）']], s.fit, v => { s.fit = v; })));
  const sheetBox = h('div', { class: 'fields hidden' },
    field('紙張', select([['a4p', 'A4 直式'], ['a4l', 'A4 橫式'], ['a3p', 'A3 直式'], ['a3l', 'A3 橫式']], s.paper, v => { s.paper = v; })),
    field('每頁排列', select([['2x2', '2 欄 × 2 列（4 張）'], ['2x3', '2 欄 × 3 列（6 張）'], ['3x3', '3 欄 × 3 列（9 張）'], ['3x4', '3 欄 × 4 列（12 張）'], ['4x5', '4 欄 × 5 列（20 張）']], s.perPage, v => { s.perPage = v; })));
  const longBox = h('div', { class: 'fields hidden' },
    h('div', { class: 'field' }, h('span', {}, '方向'), segmented([['v', '直向（上下接）'], ['h', '橫向（左右接）']], s.dir, v => { s.dir = v; })));
  const common = h('div', { class: 'fields', style: { marginTop: '12px' } },
    field('間距（像素）', numberInput(s.gap, { min: 0, max: 200 }, v => { s.gap = Math.max(0, v | 0); })),
    field('背景顏色', h('input', { type: 'color', value: s.bg, oninput: e => { s.bg = e.target.value; } })),
    field('標題（選填，顯示在最上方）', h('input', { type: 'text', placeholder: '例如：115 級美術班班展作品', oninput: e => { s.title = e.target.value; } })),
    h('div', { class: 'field' }, h('span', {}, ' '), checkbox('在圖片下方顯示檔名（作品名稱）', s.captions, v => { s.captions = v; })));

  root.append(h('div', { class: 'panel' },
    segmented([['grid', '網格拼貼（一張圖）'], ['sheet', '作品縮圖總覽（PDF 列印）'], ['long', '長圖拼接']], s.mode, v => { s.mode = v; gridBox.classList.toggle('hidden', v !== 'grid'); sheetBox.classList.toggle('hidden', v !== 'sheet'); longBox.classList.toggle('hidden', v !== 'long'); }),
    h('div', { style: { marginTop: '14px' } }, gridBox, sheetBox, longBox), common,
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '小技巧：把檔名改成作品名稱或「座號_姓名」，開啟「顯示檔名」就能直接當作品標籤；也可以先用「批次重新命名」工具整理檔名。')));

  async function gridCanvas(files, W, H, cols, rows, onEach) {
    const gap = s.gap, titleH = s.title ? Math.round(W * 0.05) : 0;
    const cellW = (W - gap * (cols + 1)) / cols;
    const capH = s.captions ? Math.round(Math.max(18, cellW * 0.075)) : 0;
    let cellH;
    if (H) cellH = (H - titleH - gap * (rows + 1)) / rows - capH;
    else cellH = s.aspect === 'orig' ? cellW : cellW / Number(s.aspect);
    const realH = H || Math.round(titleH + gap * (rows + 1) + rows * (cellH + capH));
    const c = makeCanvas(W, realH), g = c.getContext('2d');
    g.fillStyle = s.bg; g.fillRect(0, 0, W, realH);
    const ink = (() => { const n = parseInt(s.bg.slice(1), 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 140 ? '#222' : '#eee'; })();
    if (titleH) { g.fillStyle = ink; g.font = `700 ${Math.round(titleH * 0.55)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.title, W / 2, titleH / 2 + gap / 2); }
    for (let i = 0; i < files.length; i++) {
      const img = await decodeImage(files[i]);
      const cx = i % cols, cy = Math.floor(i / cols);
      const x = gap + cx * (cellW + gap), y = titleH + gap + cy * (cellH + capH + gap);
      drawFit(g, img, x, y, cellW, cellH, s.aspect === 'orig' ? 'contain' : s.fit);
      img.close();
      if (capH) caption(g, splitName(files[i].name)[0], x, y + cellH + capH * 0.18, cellW, Math.round(capH * 0.62), ink);
      onEach && onEach(i);
    }
    return c;
  }

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '選擇多張圖片，用 ↑ ↓ 調整排列順序', sortable: true, naming: false, startLabel: '開始排版',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    validate: files => (files.length < 2 && s.mode !== 'sheet' ? '請至少加入兩張圖片' : ''),
    combine: async (files, ctx) => {
      const base = sanitizeName(s.title || { grid: '拼貼', sheet: '作品總覽', long: '長圖' }[s.mode]);
      if (s.mode === 'grid') {
        const cols = s.cols || Math.ceil(Math.sqrt(files.length));
        const c = await gridCanvas(files, s.width, null, cols, Math.ceil(files.length / cols), i => { ctx.itemProgress(i, 1); ctx.progress((i + 1) / (files.length + 1)); });
        const blob = await canvasToBlob(c, 'image/jpeg', 0.92); releaseCanvas(c);
        return [{ name: base + '.jpg', blob }];
      }
      if (s.mode === 'sheet') {
        const [cols, rows] = s.perPage.split('x').map(Number), per = cols * rows, [W, H] = PAPER[s.paper];
        const PDFLib = await getPDFLib(), pdf = await PDFLib.PDFDocument.create();
        const ptW = W / 300 * 72, ptH = H / 300 * 72;
        for (let p = 0; p * per < files.length; p++) {
          if (ctx.isCancelled()) throw new DOMException('取消', 'AbortError');
          const chunk = files.slice(p * per, p * per + per);
          const keepTitle = s.title; if (p > 0) s.title = '';
          const c = await gridCanvas(chunk, W, H, cols, rows, i => ctx.itemProgress(p * per + i, 1));
          s.title = keepTitle;
          const blob = await canvasToBlob(c, 'image/jpeg', 0.88); releaseCanvas(c);
          const jpg = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          pdf.addPage([ptW, ptH]).drawImage(jpg, { x: 0, y: 0, width: ptW, height: ptH });
          ctx.progress(Math.min(1, (p + 1) * per / files.length));
        }
        const bytes = await pdf.save();
        return [{ name: base + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
      }
      // 長圖：先讀尺寸，統一寬（或高）
      const dims = [];
      for (const f of files) { const im = await decodeImage(f); dims.push([im.width, im.height]); im.close(); }
      const v = s.dir === 'v', gap = s.gap;
      const side = Math.min(v ? 1600 : 1400, Math.max(...dims.map(d => (v ? d[0] : d[1]))));
      const lens = dims.map(([w, hh]) => Math.round(v ? hh * side / w : w * side / hh));
      const total = lens.reduce((a, b) => a + b, 0) + gap * (files.length - 1);
      if (total > 32000) throw new Error('拼接後太長（超過 32000 像素），請減少圖片數量');
      const c = makeCanvas(v ? side : total, v ? total : side), g = c.getContext('2d');
      g.fillStyle = s.bg; g.fillRect(0, 0, c.width, c.height);
      let pos = 0;
      for (let i = 0; i < files.length; i++) {
        const im = await decodeImage(files[i]);
        if (v) g.drawImage(im.source, 0, pos, side, lens[i]); else g.drawImage(im.source, pos, 0, lens[i], side);
        im.close(); pos += lens[i] + gap;
        ctx.itemProgress(i, 1); ctx.progress((i + 1) / files.length);
      }
      const blob = await canvasToBlob(c, 'image/jpeg', 0.9); releaseCanvas(c);
      return [{ name: base + '.jpg', blob }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
