// 圖片拼貼與作品排版（進階版）
// 版型：等高排列、瀑布流、整齊網格、一大多小、作品總覽 PDF、作品集頁面 PDF、長圖
// 功能：即時預覽、拖曳交換、調整構圖（平移／縮放）、畫布尺寸、圓角／相框／陰影／背景、標題字型、作品資訊標籤
import { h, toolHeader, field, segmented, select, numberInput, checkbox, rangeInput, splitName, sanitizeName, toast } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { getPDFLib } from '../core/loader.js';
import * as LY from '../core/layouts.js';
import { createCropper } from '../core/cropper.js';

const FONTS = {
  sans: '"PingFang TC","Noto Sans TC","Microsoft JhengHei","Heiti TC",sans-serif',
  serif: '"Songti TC","Noto Serif TC","PMingLiU","MingLiU",serif',
  kai: '"Kaiti TC","BiauKai","DFKai-SB",serif',
  en: 'Georgia,"Times New Roman","Songti TC","Noto Serif TC",serif',
};
const CANVAS = {
  '4:3': { size: [2400, 1800], label: '簡報 4:3（2400×1800）' },
  '16:9': { size: [2560, 1440], label: '簡報 16:9（2560×1440）' },
  '1:1': { size: [2160, 2160], label: 'IG 正方形 1:1' },
  '4:5': { size: [2160, 2700], label: 'IG 直式 4:5' },
  '9:16': { size: [1440, 2560], label: '限時動態 9:16' },
  a4l: { size: [3508, 2480], label: 'A4 橫向（300 DPI）' },
  a4p: { size: [2480, 3508], label: 'A4 直向（300 DPI）' },
  a3l: { size: [4961, 3508], label: 'A3 橫向（300 DPI）' },
  auto: { size: null, label: '自動高度（寬 3000）' },
};
const PAPER = { a4p: [2480, 3508], a4l: [3508, 2480], a3p: [3508, 4961], a3l: [4961, 3508] };

function luminanceOf(hex) { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114); }
function rrect(g, x, y, w, hh, r) { r = Math.max(0, Math.min(r, w / 2, hh / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function clampText(g, t, maxW) { let s = t; while (g.measureText(s).width > maxW && s.length > 1) s = s.slice(0, -1); return s === t ? s : s.slice(0, -1) + '…'; }

export function render(root, t) {
  const s = {
    mode: 'justified', canvas: '4:3', cols: 0, gapPct: 1.2, marginPct: 3.5, cellAspect: '1', fit: 'cover',
    bgType: 'solid', bg: '#ffffff', bg2: '#dcefff', radius: 0, frame: 0, frameColor: '#ffffff', shadow: false,
    title: '', subtitle: '', font: 'sans', align: 'center', caption: 'none',
    tpPos: 'none', tpBody: '', tpRatio: 34, tpSize: 100, tpTint: true,
    paper: 'a4p', perPage: '3x4', pf: 'a4p', pfFooter: '', dir: 'v', interact: 'swap',
  };
  let order = [];
  const thumbs = new Map(), meta = new Map();
  const M = f => { if (!meta.has(f)) meta.set(f, { title: splitName(f.name)[0], sub: '', text: '', px: 0, py: 0, zoom: 1 }); return meta.get(f); };
  let page = 0, pages = 1, lastLayouts = [], selected = null;

  root.append(toolHeader(t, { extra: '多種版型的拼貼與作品排版：等高排列（作品不裁切）、瀑布流、網格、一大多小，或做成作品總覽與作品集 PDF。右側即時預覽，可拖曳交換、調整構圖，確定後再輸出。' }));

  // ─── 設定面板 ───
  const rr = () => schedule();
  let tT; const debounce = () => { clearTimeout(tT); tT = setTimeout(rr, 250); };
  const modeHelp = h('p', { class: 'muted', style: { fontSize: '.82rem', margin: '8px 0 0' } });
  const HELP = {
    justified: '每一列高度相同、自動填滿寬度，作品完全不裁切，最適合美術作品。',
    masonry: '欄寬相同、依作品比例往下排（像 Pinterest），作品不裁切。',
    grid: '整齊的格子，可選格子比例；填滿模式下可調整每張的構圖。',
    feature: '第一張當主視覺放大，其餘排在旁邊；可調整構圖。',
    sheet: '多頁 A4／A3 作品縮圖總覽，適合列印成作品清單。',
    portfolio: '一頁一件作品，旁邊排作品名稱、作者／媒材與創作理念，輸出多頁 PDF，可作為作品集或備審資料。',
    long: '把截圖或圖片上下（或左右）接成一張長圖。',
  };
  const canvasRow = field('畫布尺寸', select(Object.entries(CANVAS).map(([k, v]) => [k, v.label]), s.canvas, v => { s.canvas = v; rr(); }));
  const colsRow = field('欄數（0 = 自動）', numberInput(s.cols, { min: 0, max: 12 }, v => { s.cols = Math.max(0, v | 0); rr(); }));
  const aspectRow = field('格子比例', select([['1', '正方形'], ['0.75', '直式 3:4'], ['1.333', '橫式 4:3'], ['1.5', '橫式 3:2']], s.cellAspect, v => { s.cellAspect = v; rr(); }));
  const fitRow = field('擺放方式', select([['cover', '填滿格子（可調整構圖）'], ['contain', '完整顯示（不裁切）']], s.fit, v => { s.fit = v; rr(); }));
  const paperRow = field('紙張', select([['a4p', 'A4 直式'], ['a4l', 'A4 橫式'], ['a3p', 'A3 直式'], ['a3l', 'A3 橫式']], s.paper, v => { s.paper = v; rr(); }));
  const perRow = field('每頁排列', select([['2x2', '2 欄 × 2 列'], ['2x3', '2 欄 × 3 列'], ['3x3', '3 欄 × 3 列'], ['3x4', '3 欄 × 4 列'], ['4x5', '4 欄 × 5 列']], s.perPage, v => { s.perPage = v; page = 0; rr(); }));
  const pfRow = field('作品集版面', select([['a4p', 'A4 直式：上圖下文'], ['a4l', 'A4 橫式：左圖右文']], s.pf, v => { s.pf = v; rr(); }));
  const pfFootRow = field('頁尾文字（選填）', h('input', { type: 'text', placeholder: '例如：王小明 作品集｜師大附中美術班', oninput: e => { s.pfFooter = e.target.value; debounce(); } }));
  const dirRow = h('div', { class: 'field' }, h('span', {}, '方向'), segmented([['v', '直向（上下接）'], ['h', '橫向（左右接）']], s.dir, v => { s.dir = v; rr(); }));
  const layoutFields = h('div', { class: 'fields', style: { marginTop: '12px' } });

  const bg2In = h('input', { type: 'color', value: s.bg2, class: 'hidden', oninput: e => { s.bg2 = e.target.value; rr(); } });
  const styleBox = h('div', {},
    h('h3', { style: { marginTop: '18px' } }, '樣式'),
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, h('span', {}, '間距'), rangeInput(s.gapPct, 0, 5, 0.1, v => { s.gapPct = v; rr(); }, v => v.toFixed(1) + '%')),
      h('div', { class: 'field' }, h('span', {}, '外圍留白'), rangeInput(s.marginPct, 0, 10, 0.5, v => { s.marginPct = v; rr(); }, v => v + '%')),
      h('div', { class: 'field' }, h('span', {}, '圓角'), rangeInput(s.radius, 0, 40, 1, v => { s.radius = v; rr(); }, v => (v ? String(v) : '無'))),
      h('div', { class: 'field' }, h('span', {}, '相框寬度'), rangeInput(s.frame, 0, 30, 1, v => { s.frame = v; rr(); }, v => (v ? String(v) : '無'))),
      field('相框顏色', h('input', { type: 'color', value: s.frameColor, oninput: e => { s.frameColor = e.target.value; rr(); } })),
      h('div', { class: 'field' }, h('span', {}, '背景'), select([['solid', '單色'], ['gradient', '漸層']], s.bgType, v => { s.bgType = v; bg2In.classList.toggle('hidden', v !== 'gradient'); rr(); }),
        h('div', { class: 'row', style: { marginTop: '6px', flexWrap: 'nowrap' } }, h('input', { type: 'color', value: s.bg, oninput: e => { s.bg = e.target.value; rr(); } }), bg2In)),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('柔和陰影', s.shadow, v => { s.shadow = v; rr(); }))),
    h('h3', { style: { marginTop: '18px' } }, '文字'),
    h('div', { class: 'fields' },
      field('標題', h('input', { type: 'text', placeholder: '例如：115 級美術班班展', oninput: e => { s.title = e.target.value; debounce(); } }), { wide: true }),
      field('副標題', h('input', { type: 'text', placeholder: '例如：2026.12.20–12.27｜附中藝廊', oninput: e => { s.subtitle = e.target.value; debounce(); } }), { wide: true }),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體'], ['en', '襯線（英文）']], s.font, v => { s.font = v; rr(); })),
      field('對齊', select([['center', '置中'], ['left', '靠左']], s.align, v => { s.align = v; rr(); })),
      field('作品標籤', select([['none', '不顯示'], ['title', '作品名稱'], ['both', '作品名稱＋作者／媒材']], s.caption, v => { s.caption = v; rr(); }))),
    h('h3', { style: { marginTop: '18px' } }, '文字說明欄'),
    h('div', { class: 'fields' },
      field('位置', select([['none', '不加'], ['left', '左邊'], ['right', '右邊'], ['top', '上方'], ['bottom', '下方']], s.tpPos, v => { s.tpPos = v; rr(); })),
      h('div', { class: 'field' }, h('span', {}, '說明欄大小'), rangeInput(s.tpRatio, 15, 60, 1, v => { s.tpRatio = v; rr(); }, v => v + '%')),
      h('div', { class: 'field' }, h('span', {}, '文字大小'), rangeInput(s.tpSize, 60, 160, 5, v => { s.tpSize = v; rr(); }, v => v + '%')),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('說明欄淡色底', s.tpTint, v => { s.tpTint = v; rr(); })),
      field('創作說明', h('textarea', { rows: 5, placeholder: '寫下創作理念或展覽說明；上方的「標題」「副標題」會一起放進說明欄', oninput: e => { s.tpBody = e.target.value; debounce(); } }), { wide: true })),
    h('p', { class: 'muted', style: { fontSize: '.82rem', margin: '6px 0 0' } }, '開啟說明欄時，標題與副標題會移到說明欄裡；文字太多時會自動縮小。適用等高排列、瀑布流、整齊網格、一大多小。'));

  const modeSel = select([['justified', '等高排列（推薦・不裁切）'], ['masonry', '瀑布流（不裁切）'], ['grid', '整齊網格'], ['feature', '一大多小'], ['sheet', '作品總覽 PDF'], ['portfolio', '作品集頁面 PDF'], ['long', '長圖拼接']], s.mode, v => { s.mode = v; page = 0; selected = null; syncFields(); rr(); });
  const settings = h('div', { class: 'panel' }, h('h3', {}, '版型'), modeSel, modeHelp, layoutFields, styleBox);

  // ─── 作品資訊 ───
  const metaBox = h('div', { class: 'meta-list' });
  const bulkIn = h('input', { type: 'text', placeholder: '一次套用到全部的作者／媒材，例如：王小明｜壓克力', style: { flex: 1, minWidth: '200px' } });
  const metaPanel = h('details', { class: 'panel' }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '作品資訊（標籤與作品集用）'),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '預設用檔名當作品名稱。「作者／媒材」顯示在名稱下方；「創作理念」用於作品集頁面。'),
    h('div', { class: 'row' }, bulkIn, h('button', { class: 'btn small', onclick: () => { order.forEach(f => { M(f).sub = bulkIn.value; }); renderMetaEditor(); rr(); } }, '全部套用')),
    metaBox);
  function renderMetaEditor() {
    metaBox.innerHTML = '';
    const pf = s.mode === 'portfolio';
    order.forEach((f, i) => {
      const m = M(f), th = thumbs.get(f);
      const img = h('div', { class: 'meta-thumb' });
      if (th) { th.url = th.url || th.source.toDataURL('image/jpeg', 0.6); img.style.backgroundImage = `url(${th.url})`; }
      metaBox.append(h('div', { class: 'meta-row' }, img,
        h('div', { class: 'meta-fields' },
          h('input', { type: 'text', value: m.title, placeholder: `作品名稱（第 ${i + 1} 張）`, oninput: e => { m.title = e.target.value; debounce(); } }),
          h('input', { type: 'text', value: m.sub, placeholder: '作者／媒材／尺寸／年份', oninput: e => { m.sub = e.target.value; debounce(); } }),
          pf ? h('textarea', { rows: 3, placeholder: '創作理念（排在作品旁）', style: { minHeight: '70px' }, oninput: e => { m.text = e.target.value; debounce(); } }, m.text) : null)));
    });
    if (!order.length) metaBox.append(h('p', { class: 'muted' }, '加入圖片後可在這裡填寫'));
  }

  // ─── 預覽 ───
  const pv = h('canvas', { class: 'collage-preview', 'aria-label': '排版預覽' });
  const pvEmpty = h('p', { class: 'muted', style: { padding: '40px 10px', textAlign: 'center' } }, '加入圖片後，這裡會即時顯示排版結果');
  const pvInfo = h('div', { class: 'muted', style: { fontSize: '.82rem' } });
  const pager = h('div', { class: 'row hidden', style: { justifyContent: 'center' } },
    h('button', { class: 'btn small', onclick: () => { if (page > 0) { page--; rr(); } } }, '‹ 上一頁'), h('span', { class: 'pg' }, ''),
    h('button', { class: 'btn small', onclick: () => { if (page < pages - 1) { page++; rr(); } } }, '下一頁 ›'));
  const zoomIn = h('input', { type: 'range', min: 1, max: 3, step: 0.01, value: 1, style: { flex: 1 }, oninput: e => { if (selected != null) { M(order[selected]).zoom = parseFloat(e.target.value); rr(); } } });
  const adjustBar = h('div', { class: 'row hidden', style: { marginTop: '8px' } }, h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '縮放'), zoomIn,
    h('button', { class: 'btn small', onclick: () => { if (selected != null) { Object.assign(M(order[selected]), { px: 0, py: 0, zoom: 1 }); zoomIn.value = 1; rr(); } } }, '重設構圖'));
  const interactTip = h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '8px' } }, '按住一張圖片拖到另一張的位置，兩張就會交換。');
  const interactSeg = segmented([['swap', '拖曳＝交換位置'], ['adjust', '拖曳＝調整構圖']], s.interact, v => {
    s.interact = v; selected = null; adjustBar.classList.toggle('hidden', v !== 'adjust');
    interactTip.textContent = v === 'adjust' ? '點選一張圖片，在格子裡拖曳移動畫面、用滑桿（或滑鼠滾輪）縮放，決定要裁掉哪裡。' : '按住一張圖片拖到另一張的位置，兩張就會交換。';
    rr();
  });
  // 最後裁切：在完成的版面上自由框選要輸出的範圍
  let cropOn = false, cropSrc = null, cropKey = '', cropRect = null;
  const cropper = createCropper({ onChange: r => { if (r && cropOn) { cropRect = r; cropInfo.textContent = `裁切後 ${r.w} × ${r.h} px`; } } });
  cropper.el.classList.add('hidden');
  const cropInfo = h('span', { class: 'muted', style: { fontSize: '.82rem' } });
  const cropAspect = select([['', '自由比例'], ['1.3333', '4:3'], ['1.7778', '16:9'], ['1', '1:1'], ['0.8', '4:5'], ['0.5625', '9:16'], ['1.4142', 'A4 橫'], ['0.7071', 'A4 直']], '', v => { cropper.setAspect(v ? Number(v) : null); });
  const cropOpts = h('div', { class: 'row hidden', style: { marginTop: '8px' } }, h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '比例'), cropAspect,
    h('button', { class: 'btn small', onclick: () => { cropper.setAspect(cropAspect.value ? Number(cropAspect.value) : null); } }, '重設範圍'), cropInfo);
  const cropCheck = checkbox('最後自由裁切（拖曳框選要輸出的範圍）', false, v => {
    cropOn = v; cropKey = ''; cropRect = null; cropInfo.textContent = '';
    cropOpts.classList.toggle('hidden', !v); cropper.el.classList.toggle('hidden', !v); pvBox.classList.toggle('hidden', v);
    interactSeg.style.visibility = v ? 'hidden' : ''; interactTip.classList.toggle('hidden', v); adjustBar.classList.toggle('hidden', v || s.interact !== 'adjust');
    rr();
  });
  const cropRow = h('div', { style: { marginTop: '10px' } }, cropCheck, cropOpts);
  const pvBox = h('div', { class: 'collage-stage' }, pvEmpty, pv);
  const previewPanel = h('div', { class: 'panel collage-pv' },
    h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '10px' } }, h('h3', { style: { margin: 0 } }, '即時預覽'), interactSeg),
    pvBox, cropper.el, adjustBar, cropRow, pager, pvInfo, interactTip);

  function syncFields() {
    const m = s.mode, single = ['justified', 'masonry', 'grid', 'feature'].includes(m), cropModes = ['grid', 'feature', 'sheet'].includes(m);
    layoutFields.innerHTML = '';
    if (single) layoutFields.append(canvasRow);
    if (['masonry', 'grid'].includes(m)) layoutFields.append(colsRow);
    if (m === 'grid') layoutFields.append(aspectRow);
    if (cropModes) layoutFields.append(fitRow);
    if (m === 'sheet') layoutFields.append(paperRow, perRow);
    if (m === 'portfolio') layoutFields.append(pfRow, pfFootRow);
    if (m === 'long') layoutFields.append(dirRow);
    modeHelp.textContent = HELP[m];
    const canCrop = !['sheet', 'portfolio'].includes(m);
    cropRow.classList.toggle('hidden', !canCrop);
    if (!canCrop && cropOn) cropCheck.querySelector('input').click();
    styleBox.classList.toggle('hidden', m === 'long');
    interactSeg.classList.toggle('hidden', !cropModes);
    if (!cropModes && s.interact !== 'swap') interactSeg.querySelector('button').click();
    if (s.interact === 'swap') interactTip.textContent = '按住一張圖片拖到另一張的位置，兩張就會交換。';
    if (m === 'portfolio') { metaPanel.open = true; interactTip.textContent = '作品集一頁一件作品，可用「上一頁／下一頁」檢查；順序請用清單的 ↑ ↓ 調整。'; }
    renderMetaEditor();
  }

  async function getThumb(f) {
    if (thumbs.has(f)) return thumbs.get(f);
    const im = await decodeImage(f);
    const sc = Math.min(1, 900 / Math.max(im.width, im.height));
    const c = makeCanvas(im.width * sc, im.height * sc); c.getContext('2d').drawImage(im.source, 0, 0, c.width, c.height);
    const th = { source: c, width: im.width, height: im.height, keep: true };
    im.close(); thumbs.set(f, th); return th;
  }

  // ─── 版面計算 ───
  const panelOn = () => s.tpPos !== 'none' && ['justified', 'masonry', 'grid', 'feature'].includes(s.mode);
  function frameOpts(W) {
    const gap = W * s.gapPct / 100, side = W * s.marginPct / 100;
    const titleH = s.title && !panelOn() ? W * 0.05 : 0, subH = s.subtitle && !panelOn() ? W * 0.026 : 0;
    const top = side + titleH + subH + (titleH || subH ? Math.max(gap, W * 0.015) : 0);
    const capH = s.caption === 'none' ? 0 : W * (s.caption === 'both' ? 0.044 : 0.026);
    return { W, top, bottom: side, side, gap, capH, titleH, subH };
  }
  function computeLayouts(dims) {
    const asps = dims.map(d => d[0] / d[1]), n = asps.length;
    if (s.mode === 'long') return [{ ...LY.long(asps, { dir: s.dir, gap: Math.round(1600 * s.gapPct / 100) }), plain: true }];
    if (s.mode === 'portfolio') { const [W, H] = PAPER[s.pf]; return order.map((_, i) => ({ W, H, portfolio: true, idx: i })); }
    if (s.mode === 'sheet') {
      const [cols, rows] = s.perPage.split('x').map(Number), per = cols * rows, [W, H] = PAPER[s.paper];
      const out = [];
      for (let p = 0; p * per < Math.max(1, n); p++) {
        const o = frameOpts(W); if (p > 0) { o.top = o.side; o.titleH = o.subH = 0; }
        const part = asps.slice(p * per, p * per + per);
        const cellW = (W - o.side * 2 - o.gap * (cols - 1)) / cols, cellH = (H - o.top - o.bottom - o.gap * (rows - 1)) / rows - o.capH;
        const L = LY.grid(part.length ? part : [1], { ...o, H, cols, cellAspect: cellW / cellH });
        const dy = part.length ? Math.min(...L.cells.map(c => c.y)) - o.top : 0; // 總覽頁靠上排列
        L.cells = L.cells.slice(0, part.length).map(c => ({ ...c, y: c.y - dy, i: c.i + p * per }));
        out.push({ ...L, hideTitle: p > 0, o });
      }
      return out;
    }
    const cv = CANVAS[s.canvas] || CANVAS.auto;
    const W = cv.size ? cv.size[0] : 3000, H = cv.size ? cv.size[1] : null;
    // 文字說明欄：放在左／右／上／下，圖片區域相對縮小
    const pos = panelOn() ? s.tpPos : 'none', side = W * s.marginPct / 100;
    let aW = W, aH = H, panel = null;
    if (pos === 'left' || pos === 'right') { const pw = Math.round(W * s.tpRatio / 100); aW = W - pw; panel = { x: pos === 'left' ? 0 : aW, y: 0, w: pw, h: H }; }
    else if (pos === 'top' || pos === 'bottom') {
      const ph = H ? Math.round(H * s.tpRatio / 100) : Math.round(measurePanelH(W)); if (H) aH = H - ph; panel = { x: 0, y: 0, w: W, h: ph };
    }
    const o = { ...frameOpts(W), W: aW, H: aH };
    if (pos === 'left') o.side = side; // 與說明欄之間保留間距
    let L;
    if (s.mode === 'justified') L = LY.justified(asps, o);
    else if (s.mode === 'masonry') L = LY.masonry(asps, { ...o, cols: s.cols });
    else if (s.mode === 'grid') L = LY.grid(asps, { ...o, cols: s.cols, cellAspect: Number(s.cellAspect) });
    else L = LY.feature(asps, o);
    if (!panel) return [{ ...L, o }];
    const dx = pos === 'left' ? panel.w : 0, dy = pos === 'top' ? panel.h : 0;
    const totalH = H || L.H + panel.h;
    if (pos === 'left' || pos === 'right') panel.h = totalH;
    if (pos === 'bottom') panel.y = totalH - panel.h;
    L.cells = L.cells.map(c => ({ ...c, x: c.x + dx, y: c.y + dy }));
    return [{ ...L, W, H: totalH, o: { ...o, W }, panel }];
  }

  // ─── 文字說明欄 ───
  const tpFonts = W => { const k = s.tpSize / 100; return { head: W * 0.034 * k, sub: W * 0.02 * k, body: W * 0.019 * k }; };
  function panelLines(g, w, sizes) {
    const font = FONTS[s.font], out = [];
    if (s.title) { g.font = `700 ${sizes.head}px ${font}`; LY.wrapText(g, s.title, w).forEach(t => out.push({ t, size: sizes.head, w: 700, lh: 1.3 })); }
    if (s.subtitle) { g.font = `400 ${sizes.sub}px ${font}`; LY.wrapText(g, s.subtitle, w).forEach(t => out.push({ t, size: sizes.sub, w: 400, lh: 1.5, alpha: 0.7 })); }
    if ((s.title || s.subtitle) && s.tpBody) out.push({ rule: true, size: sizes.body });
    if (s.tpBody) { g.font = `400 ${sizes.body}px ${font}`; LY.wrapText(g, s.tpBody, w).forEach(t => out.push({ t, size: sizes.body, w: 400, lh: 1.75 })); }
    return out;
  }
  const linesH = lines => lines.reduce((a, l) => a + (l.rule ? l.size * 1.6 : l.size * l.lh), 0);
  function measurePanelH(W) { // 自動高度畫布：依文字量決定上下說明欄高度
    const c = makeCanvas(10, 10), g = c.getContext('2d'), pad = W * Math.max(0.03, s.marginPct / 100);
    const h = linesH(panelLines(g, W - pad * 2, tpFonts(W))) + pad * 2; releaseCanvas(c); return Math.max(W * 0.12, h);
  }
  function paintPanel(g, L) {
    const P = L.panel; if (!P) return;
    const W = L.W, pad = W * Math.max(0.03, s.marginPct / 100), font = FONTS[s.font];
    if (s.tpTint) { g.save(); g.globalAlpha = luminanceOf(s.bg) > 140 ? 0.05 : 0.12; g.fillStyle = luminanceOf(s.bg) > 140 ? '#000' : '#fff'; g.fillRect(P.x, P.y, P.w, P.h); g.restore(); }
    const iw = P.w - pad * 2, ih = P.h - pad * 2;
    let sizes = tpFonts(W), lines = panelLines(g, iw, sizes);
    for (let k = 0; k < 30 && linesH(lines) > ih; k++) { sizes = { head: sizes.head * 0.94, sub: sizes.sub * 0.94, body: sizes.body * 0.94 }; lines = panelLines(g, iw, sizes); }
    const total = linesH(lines), vertical = s.tpPos === 'left' || s.tpPos === 'right';
    let y = P.y + pad + (vertical ? Math.max(0, (ih - total) / 2) : Math.max(0, (ih - total) / 2));
    g.textBaseline = 'top'; g.fillStyle = inkColor();
    for (const l of lines) {
      if (l.rule) { g.save(); g.globalAlpha = 0.35; g.fillRect(s.align === 'center' ? P.x + P.w / 2 - iw * 0.1 : P.x + pad, y + l.size * 0.6, iw * 0.2, Math.max(2, W * 0.0012)); g.restore(); y += l.size * 1.6; continue; }
      g.font = `${l.w} ${l.size}px ${font}`; g.globalAlpha = l.alpha || 1;
      const isBody = l.lh > 1.7;
      g.textAlign = isBody || s.align === 'left' ? 'left' : 'center';
      g.fillText(l.t, g.textAlign === 'left' ? P.x + pad : P.x + P.w / 2, y); g.globalAlpha = 1;
      y += l.size * l.lh;
    }
  }

  // ─── 繪製 ───
  function paintBackground(g, W, H) {
    if (s.bgType === 'gradient') { const gr = g.createLinearGradient(0, 0, W * 0.3, H); gr.addColorStop(0, s.bg); gr.addColorStop(1, s.bg2); g.fillStyle = gr; }
    else g.fillStyle = s.bg;
    g.fillRect(0, 0, W, H);
  }
  const inkColor = () => (luminanceOf(s.bg) > 140 ? '#14202c' : '#f1f5f9');
  function paintTitle(g, L) {
    const o = L.o; if (!o || L.hideTitle) return;
    const font = FONTS[s.font], x = s.align === 'left' ? o.side : L.W / 2;
    g.textAlign = s.align === 'left' ? 'left' : 'center'; g.textBaseline = 'middle'; g.fillStyle = inkColor();
    let y = o.side;
    if (o.titleH) { g.font = `700 ${Math.round(o.titleH * 0.72)}px ${font}`; g.fillText(clampText(g, s.title, L.W - o.side * 2), x, y + o.titleH / 2); y += o.titleH; }
    if (o.subH) { g.globalAlpha = 0.72; g.font = `400 ${Math.round(o.subH * 0.68)}px ${font}`; g.fillText(clampText(g, s.subtitle, L.W - o.side * 2), x, y + o.subH / 2); g.globalAlpha = 1; }
  }
  function paintCell(g, L, c, img, m) {
    const iw = img.width, ih = img.height;
    let r = { x: c.x, y: c.y, w: c.w, h: c.h };
    const cover = c.crop && s.fit === 'cover';
    if (c.crop && !cover) { const k = Math.min(c.w / iw, c.h / ih); r = { x: c.x + (c.w - iw * k) / 2, y: c.y + (c.h - ih * k) / 2, w: iw * k, h: ih * k }; }
    const unit = L.W / 1000, rad = s.radius * unit, fr = s.frame * unit;
    if (s.shadow) { g.save(); g.shadowColor = 'rgba(15,30,45,.28)'; g.shadowBlur = 14 * unit; g.shadowOffsetY = 5 * unit; g.fillStyle = fr ? s.frameColor : '#ffffff'; rrect(g, r.x, r.y, r.w, r.h, rad); g.fill(); g.restore(); }
    if (fr) { g.fillStyle = s.frameColor; rrect(g, r.x, r.y, r.w, r.h, rad); g.fill(); }
    const ir = { x: r.x + fr, y: r.y + fr, w: Math.max(1, r.w - fr * 2), h: Math.max(1, r.h - fr * 2) };
    g.save(); rrect(g, ir.x, ir.y, ir.w, ir.h, Math.max(0, rad - fr)); g.clip();
    g.imageSmoothingQuality = 'high';
    if (cover) {
      const k = Math.max(ir.w / iw, ir.h / ih) * (m.zoom || 1), dw = iw * k, dh = ih * k, ex = dw - ir.w, ey = dh - ir.h;
      g.drawImage(img.source, ir.x - ex * ((m.px || 0) + 1) / 2, ir.y - ey * ((m.py || 0) + 1) / 2, dw, dh);
    } else g.drawImage(img.source, ir.x, ir.y, ir.w, ir.h);
    g.restore();
    if (c.capH && s.caption !== 'none') {
      const font = FONTS[s.font], tx = s.align === 'left' ? r.x : r.x + r.w / 2, wMax = Math.max(c.w, r.w) * 0.98;
      g.textAlign = s.align === 'left' ? 'left' : 'center'; g.textBaseline = 'top'; g.fillStyle = inkColor();
      const big = s.caption === 'both' ? c.capH * 0.4 : c.capH * 0.62;
      g.font = `600 ${Math.round(big)}px ${font}`; g.fillText(clampText(g, m.title || '', wMax), tx, c.y + c.h + c.capH * 0.14);
      if (s.caption === 'both' && m.sub) { g.globalAlpha = 0.7; g.font = `400 ${Math.round(c.capH * 0.3)}px ${font}`; g.fillText(clampText(g, m.sub, wMax), tx, c.y + c.h + c.capH * 0.6); g.globalAlpha = 1; }
    }
    return r;
  }
  function paintPortfolio(g, L, img, m, pageNo, total) {
    const { W, H } = L, font = FONTS[s.font], ink = inkColor(), mg = W * 0.075, unit = W / 1000, land = W > H;
    const box = land ? { x: mg, y: mg, w: (W - mg * 3) * 0.6, h: H - mg * 2.4 } : { x: mg, y: mg, w: W - mg * 2, h: H * 0.56 - mg };
    const k = Math.min(box.w / img.width, box.h / img.height);
    const r = { x: box.x + (box.w - img.width * k) / 2, y: box.y + (land ? (box.h - img.height * k) / 2 : box.h - img.height * k), w: img.width * k, h: img.height * k };
    paintCell(g, L, { ...r, capH: 0, crop: false }, img, m);
    const tb = land ? { x: mg * 2 + box.w, y: mg * 1.4, w: W - box.w - mg * 3 } : { x: mg, y: box.y + box.h + mg * 0.7, w: W - mg * 2 };
    g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = ink;
    let y = tb.y;
    g.font = `700 ${Math.round(46 * unit)}px ${font}`;
    for (const line of LY.wrapText(g, m.title || '', tb.w).slice(0, 2)) { g.fillText(line, tb.x, y); y += 60 * unit; }
    if (m.sub) { g.globalAlpha = 0.68; g.font = `400 ${Math.round(22 * unit)}px ${font}`; for (const line of LY.wrapText(g, m.sub, tb.w).slice(0, 3)) { g.fillText(line, tb.x, y + 6 * unit); y += 32 * unit; } g.globalAlpha = 1; }
    y += 22 * unit; g.globalAlpha = 0.25; g.fillRect(tb.x, y, Math.min(tb.w, 120 * unit), 2 * unit); g.globalAlpha = 1; y += 28 * unit;
    if (m.text) {
      const maxY = H - mg * 1.3; let fs = 21, lines = [];
      while (fs > 13) { g.font = `400 ${Math.round(fs * unit)}px ${font}`; lines = LY.wrapText(g, m.text, tb.w); if (y + lines.length * fs * 1.75 * unit <= maxY) break; fs -= 1; }
      for (const line of lines) { if (y > maxY) break; g.fillText(line, tb.x, y); y += fs * 1.75 * unit; }
    }
    g.globalAlpha = 0.55; g.font = `400 ${Math.round(15 * unit)}px ${font}`; g.textBaseline = 'bottom';
    if (s.pfFooter) g.fillText(s.pfFooter, mg, H - mg * 0.5);
    g.textAlign = 'right'; g.fillText(`${pageNo + 1} / ${total}`, W - mg, H - mg * 0.5); g.globalAlpha = 1;
  }
  async function paintPage(L, getImg, scale = 1) {
    const c = makeCanvas(L.W * scale, L.H * scale), g = c.getContext('2d');
    g.scale(scale, scale);
    if (L.plain) { g.fillStyle = s.bg; g.fillRect(0, 0, L.W, L.H); for (const cell of L.cells) { const img = await getImg(cell.i); g.drawImage(img.source, cell.x, cell.y, cell.w, cell.h); if (!img.keep) img.close(); } return c; }
    paintBackground(g, L.W, L.H);
    if (L.portfolio) { const img = await getImg(L.idx); paintPortfolio(g, L, img, M(order[L.idx]), L.idx, order.length); if (!img.keep) img.close(); return c; }
    paintTitle(g, L); paintPanel(g, L);
    for (const cell of L.cells) { const img = await getImg(cell.i); paintCell(g, L, cell, img, M(order[cell.i])); if (!img.keep) img.close(); }
    return c;
  }

  // ─── 預覽繪製與互動 ───
  let pending = 0, drawing = false, dragFrom = null, hoverTo = null, pvScale = 1, panStart = null;
  function schedule() { clearTimeout(pending); pending = setTimeout(drawPreview, 50); }
  async function drawPreview() {
    if (drawing) { schedule(); return; }
    drawing = true;
    try {
      if (!order.length) { pv.classList.add('hidden'); pvEmpty.classList.remove('hidden'); pager.classList.add('hidden'); pvInfo.textContent = ''; return; }
      pv.classList.remove('hidden'); pvEmpty.classList.add('hidden');
      const ths = []; for (const f of order) ths.push(await getThumb(f));
      lastLayouts = computeLayouts(ths.map(x => [x.width, x.height]));
      pages = lastLayouts.length; page = Math.min(page, pages - 1);
      const L = lastLayouts[page];
      const boxW = Math.max(200, pvBox.clientWidth - 22), maxH = Math.max(320, window.innerHeight * 0.66);
      pvScale = Math.min(boxW / L.W, maxH / L.H, 1);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cropOn && !['sheet', 'portfolio'].includes(s.mode)) {
        const sc = Math.min(1, 1400 / Math.max(L.W, L.H));
        const cc = await paintPage(L, i => ths[i], sc);
        if (cropSrc) releaseCanvas(cropSrc);
        cropSrc = cc;
        const key = Math.round(L.W) + 'x' + Math.round(L.H), keep = key === cropKey ? cropRect : null;
        cropper.setImage({ source: cc, width: L.W, height: L.H });
        if (keep) cropper.setRect(keep);
        cropKey = key;
        pvInfo.textContent = `${order.length} 張圖片・版面 ${Math.round(L.W)} × ${Math.round(L.H)} px，拖曳白框選擇要保留的範圍`;
        return;
      }
      const c = await paintPage(L, i => ths[i], pvScale * dpr);
      pv.width = c.width; pv.height = c.height; pv.style.width = Math.round(L.W * pvScale) + 'px'; pv.style.height = Math.round(L.H * pvScale) + 'px';
      const g = pv.getContext('2d'); g.drawImage(c, 0, 0); releaseCanvas(c);
      g.save(); g.scale(pvScale * dpr, pvScale * dpr); g.lineWidth = 5 / pvScale;
      const cellOf = i => L.cells && L.cells.find(x => x.i === i);
      if (dragFrom != null) {
        const a = cellOf(dragFrom); if (a) { g.strokeStyle = '#1f7fd1'; g.strokeRect(a.x, a.y, a.w, a.h); }
        const b = hoverTo != null ? cellOf(hoverTo) : null; if (b && hoverTo !== dragFrom) { g.setLineDash([14 / pvScale, 9 / pvScale]); g.strokeStyle = '#d99a00'; g.strokeRect(b.x, b.y, b.w, b.h); }
      }
      if (s.interact === 'adjust' && selected != null) { const a = cellOf(selected); if (a) { g.strokeStyle = '#1f7fd1'; g.setLineDash([]); g.strokeRect(a.x, a.y, a.w, a.h); } }
      g.restore();
      pager.classList.toggle('hidden', pages < 2); pager.querySelector('.pg').textContent = `第 ${page + 1}／${pages} 頁`;
      const tooLong = L.plain && (L.H > 32000 || L.W > 32000);
      pvInfo.textContent = tooLong ? '⚠ 拼接後太長（超過 32000 像素），請減少圖片數量'
        : `${order.length} 張圖片・輸出 ${Math.round(L.W)} × ${Math.round(L.H)} px` + (pages > 1 ? `・共 ${pages} 頁 PDF` : (['sheet', 'portfolio'].includes(s.mode) ? '・PDF' : ''));
    } catch (e) { console.error(e); pvInfo.textContent = '預覽失敗：' + e.message; }
    finally { drawing = false; }
  }
  const toLayout = e => { const b = pv.getBoundingClientRect(); return { x: (e.clientX - b.left) / pvScale, y: (e.clientY - b.top) / pvScale }; };
  const hitIndex = e => {
    const L = lastLayouts[page]; if (!L) return null;
    if (L.portfolio) return null;
    const p = toLayout(e), c = (L.cells || []).find(c => p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h + (c.capH || 0));
    return c ? c.i : null;
  };
  pv.addEventListener('pointerdown', e => {
    const i = hitIndex(e); if (i == null) return;
    e.preventDefault(); pv.setPointerCapture(e.pointerId);
    if (s.interact === 'adjust') {
      const L = lastLayouts[page], c = L.cells.find(x => x.i === i);
      if (!c || !c.crop || s.fit !== 'cover') { toast('這張圖片完整顯示、沒有裁切，不需要調整構圖'); return; }
      selected = i; const m = M(order[i]); zoomIn.value = m.zoom || 1;
      const th = thumbs.get(order[i]), k = Math.max(c.w / th.width, c.h / th.height) * (m.zoom || 1);
      panStart = { p: toLayout(e), px: m.px || 0, py: m.py || 0, ex: th.width * k - c.w, ey: th.height * k - c.h };
      schedule(); return;
    }
    dragFrom = i; hoverTo = i; schedule();
  });
  pv.addEventListener('pointermove', e => {
    if (panStart && selected != null) {
      const p = toLayout(e), m = M(order[selected]);
      m.px = panStart.ex > 0 ? Math.max(-1, Math.min(1, panStart.px - 2 * (p.x - panStart.p.x) / panStart.ex)) : 0;
      m.py = panStart.ey > 0 ? Math.max(-1, Math.min(1, panStart.py - 2 * (p.y - panStart.p.y) / panStart.ey)) : 0;
      schedule(); return;
    }
    if (dragFrom == null) { pv.style.cursor = hitIndex(e) != null ? (s.interact === 'adjust' ? 'move' : 'grab') : 'default'; return; }
    const i = hitIndex(e); if (i !== hoverTo) { hoverTo = i; schedule(); }
  });
  pv.addEventListener('wheel', e => {
    if (s.interact !== 'adjust' || selected == null) return;
    e.preventDefault(); const m = M(order[selected]); m.zoom = Math.max(1, Math.min(3, (m.zoom || 1) * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); zoomIn.value = m.zoom; schedule();
  }, { passive: false });
  const endDrag = () => {
    panStart = null;
    if (dragFrom == null) return;
    const a = dragFrom, b = hoverTo; dragFrom = hoverTo = null;
    if (b != null && a !== b) { [order[a], order[b]] = [order[b], order[a]]; batch.setOrder(order.slice()); toast(`已交換第 ${a + 1} 張與第 ${b + 1} 張`); }
    schedule();
  };
  pv.addEventListener('pointerup', endDrag); pv.addEventListener('pointercancel', () => { dragFrom = hoverTo = null; panStart = null; schedule(); });
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });

  // ─── 檔案與輸出 ───
  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '選擇多張圖片；順序可在預覽圖上拖曳交換，或用清單的 ↑ ↓', sortable: true, naming: false, startLabel: '確定，產生檔案',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    onChange: async files => {
      order = files.slice();
      for (const k of [...thumbs.keys()]) if (!files.includes(k)) { releaseCanvas(thumbs.get(k).source); thumbs.delete(k); meta.delete(k); }
      for (const f of files) await getThumb(f).catch(() => {});
      renderMetaEditor(); schedule();
    },
    validate: files => (files.length < 2 && !['sheet', 'portfolio', 'grid'].includes(s.mode) ? '請至少加入兩張圖片' : ''),
    combine: async (files, ctx) => {
      const base = sanitizeName(s.title || { sheet: '作品總覽', portfolio: '作品集', long: '長圖' }[s.mode] || '拼貼');
      const dims = []; for (const f of files) { const th = await getThumb(f); dims.push([th.width, th.height]); }
      const layouts = computeLayouts(dims);
      if (layouts[0].plain && (layouts[0].H > 32000 || layouts[0].W > 32000)) throw new Error('拼接後太長（超過 32000 像素），請減少圖片數量');
      const full = async i => { const im = await decodeImage(files[i]); ctx.itemProgress(i, 1); return im; };
      if (!['sheet', 'portfolio'].includes(s.mode)) {
        let c = await paintPage(layouts[0], full);
        ctx.progress(0.9);
        const r = cropOn && cropper.getRect();
        if (r && r.w > 0 && r.h > 0) {
          const k = c.width / layouts[0].W, cc = makeCanvas(Math.round(r.w * k), Math.round(r.h * k));
          cc.getContext('2d').drawImage(c, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, cc.width, cc.height);
          releaseCanvas(c); c = cc;
        }
        const blob = await canvasToBlob(c, 'image/jpeg', 0.93); releaseCanvas(c);
        return [{ name: base + '.jpg', blob }];
      }
      const PDFLib = await getPDFLib(), pdf = await PDFLib.PDFDocument.create();
      for (let p = 0; p < layouts.length; p++) {
        if (ctx.isCancelled()) throw new DOMException('取消', 'AbortError');
        const L = layouts[p];
        const c = await paintPage(L, full);
        const blob = await canvasToBlob(c, 'image/jpeg', 0.9); releaseCanvas(c);
        const jpg = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const ptW = L.W / 300 * 72, ptH = L.H / 300 * 72;
        pdf.addPage([ptW, ptH]).drawImage(jpg, { x: 0, y: 0, width: ptW, height: ptH });
        ctx.progress((p + 1) / layouts.length);
      }
      return [{ name: base + '.pdf', blob: new Blob([await pdf.save()], { type: 'application/pdf' }) }];
    },
  });

  root.append(h('div', { class: 'layout-2 collage-layout' }, h('div', {}, settings, h('div', { class: 'panel' }, batch.el), metaPanel), previewPanel));
  syncFields(); drawPreview();
}
