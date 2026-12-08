// 展覽作品卡批次產生：名單（作者、作品名稱、媒材、尺寸、創作年份、創作理念）→ 多種版型 → 拼版列印 PDF
import { h, toolHeader, field, select, segmented, rangeInput, numberInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { makeCanvas, releaseCanvas, canvasToBlob } from '../core/image.js';
import { getJSZip } from '../core/loader.js';
import { encodeQR } from '../core/qr-encoder.js';
import { createDataTable } from '../core/datatable.js';
import { mm, impose, cropMarks, pagesToPdf, wrap, fitFont, FONTS, PAPERS } from '../core/printsheet.js';
import { textToPageUrl, composeArtwork } from './qrcode.js';

const COLUMNS = [
  { key: 'cls', label: '班級', aliases: ['年級', '班別'], placeholder: '115 美術班' },
  { key: 'name', label: '作者', aliases: ['姓名', '學生', '名字', '創作者'], placeholder: '王小明' },
  { key: 'title', label: '作品名稱', aliases: ['題目', '作品題目', '標題', '名稱'], placeholder: '光與影的對話' },
  { key: 'medium', label: '媒材', aliases: ['材質', '媒介', '技法'], placeholder: '壓克力、畫布' },
  { key: 'size', label: '尺寸', aliases: ['大小', '規格'], placeholder: '60.5 × 72.7 cm' },
  { key: 'year', label: '創作年份', aliases: ['年份', '年代', '創作時間', '時間', '日期', '完成年份', '創作日期'], placeholder: '2026' },
  { key: 'statement', label: '創作理念', aliases: ['理念', '作品說明', '說明', '創作說明', '自述'], multiline: true, placeholder: '寫下這件作品想表達的想法…' },
  { key: 'mode', label: '理念顯示', aliases: ['顯示方式', 'qr'], options: ['', '印出文字', '只放 QR Code', '文字＋QR Code', '不顯示'] },
];
const MODE_OF = { '印出文字': 'text', '文字': 'text', '只放 QR Code': 'qr', 'QR': 'qr', 'qr': 'qr', '文字＋QR Code': 'both', '兩者': 'both', '不顯示': 'none' };
const SAMPLE = [
  { cls: '115 美術班', name: '王小明', title: '光與影的對話', medium: '壓克力、畫布', size: '60.5 × 72.7 cm', year: '2026', statement: '以校園清晨走廊的光影為題材，透過厚塗與刮除的技法，表現光線在牆面上移動的節奏，也記錄高中生活中安靜而專注的片刻。' },
  { cls: '115 美術班', name: '林小華', title: '城市的呼吸', medium: '水彩、紙', size: '39 × 54 cm', year: '2026', statement: '從捷運車窗望出去的城市，像一個不停起伏的生命體。作品以濕中濕的水彩技法，讓顏色自然暈染，呈現城市的流動感。', mode: '文字＋QR Code' },
  { cls: '115 美術班', name: '陳怡君', title: '記憶的容器', medium: '陶土、釉藥', size: '25 × 25 × 32 cm', year: '2025', statement: '收集家人用過的舊物紋理壓印在陶土上，讓器物成為保存記憶的容器。每一道刻痕都對應一段家族故事：外婆的縫紉機、父親的工具箱、我小時候的玩具。作品邀請觀者靠近觀看，在細小的紋理中想起自己的記憶。', mode: '只放 QR Code' },
];
const SIZES = {
  a6: [148, 105, 'A6（14.8 × 10.5 cm）'], postcard: [150, 100, '明信片（15 × 10 cm）'], biz: [90, 55, '名片（9 × 5.5 cm）'],
  sq: [100, 100, '方形（10 × 10 cm）'], a5: [210, 148, 'A5（21 × 14.8 cm）'], custom: [120, 80, '自訂尺寸'],
};
const LAYOUTS = [['museum', '美術館（靠左）'], ['classic', '經典置中'], ['band', '色帶標題'], ['label', '簡潔標籤（不含理念）']];

export function render(root, t) {
  const s = { lineLen: 35, qrScale: 70, layout: 'museum', size: 'a6', cw: 120, ch: 80, landscape: true, font: 'sans', accent: '#1f5f99', scale: 100, border: true,
    show: { cls: true, medium: true, size: true, year: true }, stMode: 'auto', quote: true, paper: 'a4', marks: true, gap: 4, perPage: 'sheet', pi: 0 };

  root.append(toolHeader(t, { extra: '班展、成果展用的作品說明卡：匯入 Excel 名單（作者、作品名稱、媒材、尺寸、創作年份、創作理念），選版型與尺寸，一次產生可列印的 PDF。' }));

  let table = null;
  table = createDataTable({ columns: COLUMNS, sample: SAMPLE, templateName: '作品卡名單範本', onChange: rows => { s.pi = Math.min(s.pi, Math.max(0, rows.length - 1)); if (table) schedule(); },
    hint: 'Excel 第一列放標題（例如：班級、作者、作品名稱、媒材、尺寸、創作年份、創作理念、理念顯示），欄位順序不拘。「理念顯示」可填：印出文字、只放 QR Code、文字＋QR Code、不顯示（設定選「每張自己選」時使用）。' });

  // ── 卡片繪製 ──
  function cardSize() { const [a, b] = s.size === 'custom' ? [s.cw, s.ch] : SIZES[s.size]; const L = Math.max(a, b), S = Math.min(a, b); return s.landscape ? [L, S] : [S, L]; }
  function drawCard(g, x, y, W, H, r) {
    const F = FONTS[s.font], k = s.scale / 100, base = Math.min(W, H), pad = base * 0.085;
    const ink = '#1a1d21', sub = '#5a6270';
    g.save(); g.translate(x, y);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    if (s.border) { g.strokeStyle = '#c9ced6'; g.lineWidth = Math.max(2, base * 0.003); g.strokeRect(1, 1, W - 2, H - 2); }
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    const titleTxt = (r.title || '（作品名稱）').trim(), title = s.quote && !/^[《「『〈]/.test(titleTxt) ? `《${titleTxt}》` : titleTxt;
    const who = [s.show.cls ? r.cls : '', r.name].map(v => (v || '').trim()).filter(Boolean).join('　');
    const info = [s.show.medium ? r.medium : '', s.show.size ? r.size : '', s.show.year ? r.year : ''].map(v => (v || '').trim()).filter(Boolean).join('｜');
    // 創作理念顯示方式：text 印出、qr 只放 QR、both 兩者、none 不顯示、auto 放得下就印否則改 QR
    let mode = s.stMode === 'row' ? (MODE_OF[(r.mode || '').trim()] || 'text') : s.stMode;
    const hasSt = !!(r.statement || '').trim();
    if (!hasSt && mode !== 'none') mode = 'none';
    if (mode === 'auto') mode = s.layout === 'label' ? 'qr' : (fitsText(W, H, r) ? 'text' : 'qr');
    if (s.layout === 'label' && mode === 'both') mode = 'qr';
    const statement = (mode === 'text' || mode === 'both') && s.layout !== 'label' ? (r.statement || '').trim() : '';
    const qrOnly = mode === 'qr';
    let qrC = null, qrS = 0;
    if (mode === 'qr' || mode === 'both') {
      const url = textToPageUrl(composeArtwork({ artTitle: r.title, artClass: r.cls, artName: r.name, artMedium: r.medium, artSize: r.size, artYear: r.year, artStatement: r.statement }));
      const q = encodeQR(url, { ecl: 'L' }); qrS = (qrOnly ? Math.min(base * 0.5, W * 0.4, H * 0.6) : Math.min(base * 0.3, W * 0.28)) * s.qrScale / 100;
      qrC = { q, size: qrS };
    }
    const drawQR = (qx, qy) => {
      if (!qrC) return; const { q, size } = qrC, cell = size / (q.size + 4);
      g.fillStyle = '#fff'; g.fillRect(qx, qy, size, size); g.fillStyle = '#111';
      q.modules.forEach((row, yy) => row.forEach((b, xx) => { if (b) g.fillRect(qx + (xx + 2) * cell, qy + (yy + 2) * cell, cell + 0.6, cell + 0.6); }));
      g.fillStyle = sub; g.font = `400 ${base * 0.032}px ${F}`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(qrOnly ? '掃描閱讀創作理念' : '掃描看作品說明', qx + size / 2, qy + size + base * 0.008);
    };
    const center = s.layout === 'classic';
    const tx = center ? W / 2 : pad;
    const innerW = W - pad * 2;
    g.textBaseline = 'top'; g.textAlign = center ? 'center' : 'left';
    let yy = pad, overflow = false;
    const titleSize = base * 0.1 * k;
    const titleBlock = (color, maxW, maxLines = 2) => {
      let ts = titleSize, lines;
      for (;;) { g.font = `700 ${ts}px ${F}`; lines = wrap(g, title, maxW); if (lines.length <= maxLines || ts < base * 0.05) break; ts *= 0.92; }
      g.fillStyle = color; lines.slice(0, maxLines).forEach(l => { g.fillText(l, tx, yy); yy += ts * 1.3; });
    };
    if (s.layout === 'band') {
      const bandH = Math.max(H * 0.3, titleSize * 2.6 + (who ? titleSize * 0.9 : 0));
      g.fillStyle = s.accent; g.fillRect(0, 0, W, bandH);
      yy = pad * 0.85; titleBlock('#fff', innerW - (qrC ? 0 : 0));
      if (who) { g.font = `500 ${titleSize * 0.55}px ${F}`; g.fillStyle = 'rgba(255,255,255,.9)'; g.fillText(who, tx, yy); }
      yy = bandH + pad * 0.7;
      if (info) { fitFont(g, info, innerW, titleSize * 0.45, base * 0.03, 400, F); g.fillStyle = sub; g.fillText(info, tx, yy); yy += titleSize * 0.45 * 1.6; }
    } else {
      if (s.layout === 'label') { // 垂直置中
        const est = titleSize * 1.3 + (who ? titleSize * 0.55 * 1.6 : 0) + (info ? titleSize * 0.45 * 1.6 : 0);
        yy = Math.max(pad, (H - est) / 2);
      }
      titleBlock(ink, innerW - (qrC && (s.layout === 'label' || qrOnly) ? qrS + pad * 0.5 : 0));
      if (who) { fitFont(g, who, innerW - (qrC && (s.layout === 'label' || qrOnly) && s.layout !== 'band' ? qrS + pad * 0.5 : 0), titleSize * 0.55, base * 0.03, 500, F); g.fillStyle = ink; g.fillText(who, tx, yy); yy += titleSize * 0.55 * 1.55; }
      if (info) { fitFont(g, info, innerW - (qrC && (s.layout === 'label' || qrOnly) ? qrS + pad * 0.5 : 0), titleSize * 0.45, base * 0.03, 400, F); g.fillStyle = sub; g.fillText(info, tx, yy); yy += titleSize * 0.45 * 1.6; }
      if (statement) { yy += base * 0.02; g.fillStyle = s.accent; const lw = center ? innerW * s.lineLen / 100 : base * 0.12 * s.lineLen / 35, lh = Math.max(3, base * 0.006); g.fillRect(center ? W / 2 - lw / 2 : pad, yy, Math.min(lw, innerW), lh); yy += lh + base * 0.045; }
    }
    if (statement) {
      const maxW = innerW - (qrC ? qrS + pad * 0.6 : 0), bottom = H - pad;
      let fs = titleSize * 0.42, lines = [];
      for (;;) { g.font = `400 ${fs}px ${F}`; lines = wrap(g, statement, maxW); if (yy + lines.length * fs * 1.65 <= bottom || fs <= base * 0.026) break; fs *= 0.94; }
      g.fillStyle = ink; g.textAlign = 'left';
      for (const l of lines) { if (yy + fs * 1.65 > bottom + fs * 0.3) { overflow = true; break; } g.fillText(l, pad, yy); yy += fs * 1.65; }
    }
    if (qrC) drawQR(W - pad - qrS, s.layout === 'label' ? (H - qrS) / 2 - base * 0.02 : H - pad - qrS - base * 0.04);
    if (statement && overflow && s.stMode !== 'auto') { /* 由預覽提示 */ }
    g.restore();
    return { overflow, mode };
  }
  // 判斷創作理念能不能完整印在卡片上（給「自動」模式用）
  function fitsText(W, H, r) {
    const c = makeCanvas(Math.max(10, Math.round(W / 3)), Math.max(10, Math.round(H / 3)));
    const saved = s.stMode; s.stMode = 'text';
    const res = drawCard(c.getContext('2d'), 0, 0, c.width, c.height, r);
    s.stMode = saved; releaseCanvas(c);
    return !res.overflow;
  }

  // ── 頁面 ──
  function pages() {
    const rows = table.rows, [cw, ch] = cardSize();
    if (s.perPage === 'single') return rows.map(r => ({ wMm: cw, hMm: ch, draw: (g, W, H) => drawCard(g, 0, 0, W, H, r) }));
    const L = impose(cw, ch, s.paper, { margin: 8, gap: s.marks ? Math.max(s.gap, 0) : s.gap });
    if (!L.n) return [];
    const out = [];
    for (let i = 0; i < rows.length; i += L.n) {
      const part = rows.slice(i, i + L.n);
      out.push({ wMm: L.pw, hMm: L.ph, draw: (g) => part.forEach((r, j) => { const sl = L.slots[j], x = mm(sl.x), y = mm(sl.y), w = mm(cw), hh = mm(ch); drawCard(g, x, y, w, hh, r); if (s.marks) cropMarks(g, x, y, w, hh); }) });
    }
    return out;
  }

  // ── 預覽 ──
  const cardCv = h('canvas', { class: 'ec-card' }), sheetCv = h('canvas', { class: 'ec-sheet' });
  const pvInfo = h('small', { class: 'muted' }), sheetInfo = h('small', { class: 'muted' });
  const pager = h('div', { class: 'row', style: { gap: '6px' } },
    h('button', { class: 'btn small', onclick: () => { if (s.pi > 0) { s.pi--; schedule(); } } }, '‹'),
    h('span', { class: 'muted pg', style: { fontSize: '.85rem' } }, ''),
    h('button', { class: 'btn small', onclick: () => { if (s.pi < table.rows.length - 1) { s.pi++; schedule(); } } }, '›'));
  let tm; function schedule() { clearTimeout(tm); tm = setTimeout(preview, 60); }
  function preview() {
    const rows = table.rows, r = rows[s.pi] || SAMPLE[0], [cw, ch] = cardSize();
    const W = Math.round(mm(cw)), H = Math.round(mm(ch)), c = makeCanvas(W, H), res = drawCard(c.getContext('2d'), 0, 0, W, H, r);
    const boxW = Math.max(220, cardCv.parentElement?.clientWidth || 420) - 4, sc = Math.min(1, boxW / W, 420 / H), dpr = Math.min(2, devicePixelRatio || 1);
    cardCv.width = Math.round(W * sc * dpr); cardCv.height = Math.round(H * sc * dpr); cardCv.style.width = Math.round(W * sc) + 'px'; cardCv.style.height = Math.round(H * sc) + 'px';
    cardCv.getContext('2d').drawImage(c, 0, 0, cardCv.width, cardCv.height); releaseCanvas(c);
    pager.querySelector('.pg').textContent = rows.length ? `${s.pi + 1} / ${rows.length}` : '範例';
    const over = rows.filter(rw => { const cc = makeCanvas(Math.round(mm(cw) / 3), Math.round(mm(ch) / 3)); const o = drawCard(cc.getContext('2d'), 0, 0, cc.width, cc.height, rw).overflow; releaseCanvas(cc); return o; }).length;
    const modeTxt = { text: '印出文字', qr: '只放 QR Code', both: '文字＋QR Code', none: '不顯示理念' }[res.mode] || '';
    pvInfo.textContent = (rows.length ? '' : '目前顯示範例，匯入名單後會換成你的資料。') + (modeTxt ? `這張：${modeTxt}。` : '') + (res.overflow ? '⚠ 這張的創作理念太長、放不下，可改成「自動」或「只放 QR Code」，或調小字級、換大一點的卡片。' : '') + (over && !res.overflow ? `⚠ 有 ${over} 張卡片的創作理念放不下。` : '');
    // 版面預覽
    const L = s.perPage === 'single' ? null : impose(cw, ch, s.paper, { margin: 8, gap: s.gap });
    if (!L) { sheetCv.classList.add('hidden'); sheetInfo.textContent = `每張卡片一頁（${cw} × ${ch} mm），適合送印刷店裁切。`; return; }
    sheetCv.classList.remove('hidden');
    if (!L.n) { sheetInfo.textContent = '卡片比紙張還大，請換大一點的紙或縮小卡片。'; return; }
    const pw = mm(L.pw), ph = mm(L.ph), ss = 200 / ph;
    sheetCv.width = Math.round(pw * ss * 2); sheetCv.height = Math.round(ph * ss * 2); sheetCv.style.width = Math.round(pw * ss) + 'px'; sheetCv.style.height = Math.round(ph * ss) + 'px';
    const g = sheetCv.getContext('2d'); g.scale(ss * 2, ss * 2); g.fillStyle = '#fff'; g.fillRect(0, 0, pw, ph);
    L.slots.forEach((sl, j) => { const rr = (rows.length ? rows : SAMPLE)[j]; if (!rr) { g.strokeStyle = '#ddd'; g.lineWidth = 6; g.strokeRect(mm(sl.x), mm(sl.y), mm(cw), mm(ch)); return; } drawCard(g, mm(sl.x), mm(sl.y), mm(cw), mm(ch), rr); if (s.marks) cropMarks(g, mm(sl.x), mm(sl.y), mm(cw), mm(ch)); });
    const n = rows.length || 0;
    sheetInfo.textContent = `${s.paper.toUpperCase()} ${L.pw > L.ph ? '橫式' : '直式'}，每頁 ${L.n} 張` + (n ? `，共 ${Math.ceil(n / L.n)} 頁` : '');
  }

  // ── 設定 ──
  const customRow = h('div', { class: 'row hidden', style: { gap: '6px' } }, '寬', numberInput(s.cw, { min: 30, max: 400, style: { width: '80px' } }, v => { s.cw = v || 30; schedule(); }), 'mm × 高', numberInput(s.ch, { min: 30, max: 400, style: { width: '80px' } }, v => { s.ch = v || 30; schedule(); }), 'mm');
  const showBox = h('div', { class: 'row', style: { gap: '4px 14px' } },
    ...[['cls', '班級'], ['medium', '媒材'], ['size', '尺寸'], ['year', '創作年份']].map(([k, l]) => checkbox(l, s.show[k], v => { s.show[k] = v; schedule(); })));
  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '版型'),
    segmented(LAYOUTS, s.layout, v => { s.layout = v; schedule(); }),
    h('div', { class: 'fields', style: { marginTop: '12px' } },
      h('div', { class: 'field' }, h('span', {}, '卡片尺寸'), select(Object.entries(SIZES).map(([k, v]) => [k, v[2]]), s.size, v => { s.size = v; customRow.classList.toggle('hidden', v !== 'custom'); schedule(); }), customRow),
      h('div', { class: 'field' }, h('span', {}, '方向'), segmented([['l', '橫式'], ['p', '直式']], 'l', v => { s.landscape = v === 'l'; schedule(); })),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體']], s.font, v => { s.font = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, '字級'), rangeInput(s.scale, 70, 140, 5, v => { s.scale = v; schedule(); }, v => v + '%')),
      h('div', { class: 'field' }, h('span', {}, 'QR Code 大小'), rangeInput(s.qrScale, 40, 130, 5, v => { s.qrScale = v; schedule(); }, v => v + '%')),
      h('div', { class: 'field' }, h('span', {}, '分隔線長度'), rangeInput(s.lineLen, 10, 100, 5, v => { s.lineLen = v; schedule(); }, v => v + '%')),
      field('強調色', h('input', { type: 'color', value: s.accent, oninput: e => { s.accent = e.target.value; schedule(); } })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('細外框', s.border, v => { s.border = v; schedule(); }), checkbox('作品名稱加《》', s.quote, v => { s.quote = v; schedule(); }))),
    h('div', { class: 'field', style: { marginTop: '6px' } }, h('span', {}, '顯示欄位'), showBox),
    h('div', { class: 'field', style: { marginTop: '6px' } }, h('span', {}, '創作理念'),
      select([['auto', '自動：放得下就印出，太長就改放 QR Code'], ['text', '全部印出文字'], ['qr', '全部只放 QR Code（掃描閱讀）'], ['both', '全部印出文字＋QR Code'], ['row', '每張自己選（名單「理念顯示」欄）'], ['none', '不顯示']], s.stMode, v => { s.stMode = v; schedule(); }),
      h('small', { class: 'muted' }, 'QR Code 掃描後會開啟手機頁面，顯示作品名稱、作者、媒材與完整創作理念，不需要網路空間。理念越長 QR Code 越密；QR 調小時請印好先用手機試掃，掃不到就調大一點。')),
    h('h3', { style: { marginTop: '18px' } }, '列印'),
    h('div', { class: 'fields' },
      field('排版', select([['sheet', '多張排在一張紙上'], ['single', '一張卡一頁（送印刷店）']], s.perPage, v => { s.perPage = v; schedule(); })),
      field('紙張', select([['a4', 'A4'], ['a3', 'A3']], s.paper, v => { s.paper = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, '卡片間距'), rangeInput(s.gap, 0, 10, 1, v => { s.gap = v; schedule(); }, v => v + ' mm')),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('裁切線', s.marks, v => { s.marks = v; schedule(); }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: exportPdf }, '產生 PDF…'),
      h('button', { class: 'btn', onclick: exportPng }, '每張存成圖片（ZIP）…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '列印時請選「實際大小／100%」，不要選「符合頁面」，尺寸才會正確。'));

  async function exportPdf() {
    if (!table.rows.length) { toast('請先匯入或輸入名單'); return; }
    const ps = pages(); if (!ps.length) { toast('卡片比紙張還大，請調整尺寸', 'err'); return; }
    toast('產生中…');
    await saveAsFile(() => pagesToPdf(ps), '展覽作品卡.pdf');
  }
  async function exportPng() {
    if (!table.rows.length) { toast('請先匯入或輸入名單'); return; }
    const [cw, ch] = cardSize();
    await saveAsFile(async () => {
      const JSZip = await getJSZip(), zip = new JSZip();
      for (const [i, r] of table.rows.entries()) {
        const W = Math.round(mm(cw)), H = Math.round(mm(ch)), c = makeCanvas(W, H); drawCard(c.getContext('2d'), 0, 0, W, H, r);
        const b = await canvasToBlob(c, 'image/png'); releaseCanvas(c);
        zip.file(`${String(i + 1).padStart(2, '0')}_${(r.name || '作者').replace(/[\\/:*?"<>|]/g, '')}_${(r.title || '作品').replace(/[\\/:*?"<>|]/g, '').slice(0, 20)}.png`, b);
      }
      return zip.generateAsync({ type: 'blob' });
    }, '展覽作品卡.zip');
  }

  root.append(h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '1. 名單與作品資料'), table.el));
  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '卡片預覽'), pager),
      h('div', { class: 'ec-box' }, cardCv), pvInfo,
      h('h3', { style: { marginTop: '16px' } }, '列印版面'), h('div', { class: 'ec-box' }, sheetCv), sheetInfo)));
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });
  schedule();
}
