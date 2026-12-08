// 獎狀／證書批次產生：底圖或內建外框＋可拖曳的文字欄位（{姓名} 等代入名單），每人一頁 PDF
import { h, toolHeader, field, select, segmented, numberInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { decodeImage, makeCanvas, releaseCanvas } from '../core/image.js';
import { createDataTable } from '../core/datatable.js';
import { mm, pt, pagesToPdf, wrap, FONTS } from '../core/printsheet.js';
import { makeCertDocx } from '../core/docx-cert.js';
import { canvasToBlob } from '../core/image.js';

const COLUMNS = [
  { key: '姓名', label: '姓名', aliases: ['名字', '學生', 'name'] },
  { key: '班級', label: '班級', aliases: ['年班', '班別'] },
  { key: '獎項', label: '獎項', aliases: ['名次', '成績', '得獎'] },
  { key: '事由', label: '事由', aliases: ['比賽', '活動', '比賽名稱', '活動名稱', '項目', '研習名稱'] },
  { key: '日期', label: '日期', aliases: ['時間', '頒發日期'] },
  { key: '字號', label: '字號', aliases: ['編號', '證書字號'] },
  { key: '備註', label: '備註', aliases: ['其他', '時數'] },
];
const SAMPLE = [
  { 姓名: '王小明', 班級: '二年九班', 獎項: '第一名', 事由: '本校 115 學年度美術比賽西畫組', 日期: '115 年 12 月 20 日', 字號: '附中獎字第 0001 號' },
  { 姓名: '林小華', 班級: '二年九班', 獎項: '第二名', 事由: '本校 115 學年度美術比賽水彩組', 日期: '115 年 12 月 20 日', 字號: '附中獎字第 0002 號' },
];

const T = (text, x, y, w, size, o = {}) => ({ text, x, y, w, h: o.h || 120, size, font: o.font || 'kai', bold: !!o.bold, color: o.color || '#1a1a1a', align: o.align || 'center', vertical: !!o.vertical, lh: o.lh || 1.6, spacing: o.spacing || 0 });
const PRESETS = {
  award: { label: '獎狀（直式・橫書）', paper: 'p', frame: 'classic', els: [
    T('{字號}', 150, 32, 110, 11, { align: 'right', font: 'sans', color: '#555' }),
    T('獎　狀', 105, 58, 160, 46, { bold: true, spacing: 0.3 }),
    T('{班級}　{姓名}　同學', 105, 112, 160, 22),
    T('參加{事由}\n榮獲{獎項}，特頒此狀，以資鼓勵。', 105, 140, 150, 18, { lh: 1.9 }),
    T('○○高級中學　校長　○○○', 105, 226, 160, 18),
    T('中華民國 {日期}', 105, 252, 160, 14, { font: 'sans', color: '#333' })] },
  awardV: { label: '獎狀（橫式・直書）', paper: 'l', frame: 'classic', els: [
    T('獎　狀', 262, 30, 40, 40, { bold: true, vertical: true, h: 140, spacing: 0.3 }),
    T('{班級}　{姓名}　同學', 225, 34, 30, 22, { vertical: true, h: 150 }),
    T('參加{事由}榮獲{獎項}特頒此狀以資鼓勵', 190, 34, 60, 20, { vertical: true, h: 150, lh: 1.7 }),
    T('校長　○○○', 105, 60, 30, 22, { vertical: true, h: 120 }),
    T('中華民國　{日期}', 55, 40, 30, 16, { vertical: true, h: 150, font: 'kai' }),
    T('{字號}', 26, 30, 20, 10, { vertical: true, h: 150, font: 'sans', color: '#555' })] },
  cert: { label: '證書／研習證明（橫式）', paper: 'l', frame: 'modern', els: [
    T('{字號}', 255, 28, 100, 10, { align: 'right', font: 'sans', color: '#555' }),
    T('證　書', 148.5, 42, 200, 40, { bold: true, font: 'serif', spacing: 0.3 }),
    T('茲證明　{班級}　{姓名}', 148.5, 88, 220, 22, { font: 'serif' }),
    T('參加「{事由}」，{獎項}，特此證明。', 148.5, 112, 220, 17, { font: 'serif', lh: 1.8 }),
    T('○○高級中學', 148.5, 160, 200, 18, { font: 'serif' }),
    T('中華民國 {日期}', 148.5, 178, 200, 13, { font: 'sans', color: '#333' })] },
  thanks: { label: '感謝狀（直式）', paper: 'p', frame: 'modern', els: [
    T('感謝狀', 105, 56, 160, 44, { bold: true, font: 'serif', spacing: 0.3 }),
    T('{姓名}　{班級}', 105, 108, 160, 24, { font: 'serif' }),
    T('熱心協助{事由}，\n盡心盡力，貢獻良多，特頒此狀，以表謝忱。', 105, 136, 150, 17, { font: 'serif', lh: 1.9 }),
    T('○○高級中學　敬贈', 105, 226, 160, 18, { font: 'serif' }),
    T('中華民國 {日期}', 105, 250, 160, 14, { font: 'sans', color: '#333' })] },
};

export function render(root, t) {
  const s = { preset: 'award', paper: 'p', frame: 'classic', accent: '#a8792a', bg: null, bgName: '', bgAlignOnly: true, bgInWord: true, els: [], sel: 0, pi: 0 };
  const loadPreset = k => { const p = PRESETS[k]; s.preset = k; s.paper = p.paper; s.frame = p.frame; s.els = p.els.map(e => ({ ...e })); s.sel = 0; };
  loadPreset('award');

  root.append(toolHeader(t, { extra: '選範本或上傳自己的獎狀底圖，文字中的 {姓名}、{獎項} 等會自動換成名單內容，一次產生每個人一頁的 PDF。文字可在預覽上拖曳調整位置。' }));

  let table = null;
  table = createDataTable({ columns: COLUMNS, sample: SAMPLE, templateName: '獎狀名單範本', onChange: rows => { s.pi = Math.min(s.pi, Math.max(0, rows.length - 1)); if (table) schedule(); },
    hint: '用不到的欄位可以留白。範本文字裡寫 {欄位名稱} 就會代入，例如 {姓名}、{班級}、{獎項}、{事由}、{日期}、{字號}、{備註}。' });

  const pageMm = () => (s.paper === 'l' ? [297, 210] : [210, 297]);
  const fill = (tpl, r) => tpl.replace(/\{([^{}]+)\}/g, (m, k) => (r[k.trim()] ?? '').toString().trim());

  function drawFrame(g, W, H) {
    const a = s.accent;
    if (s.frame === 'classic') {
      g.strokeStyle = a; g.lineWidth = mm(1.6); g.strokeRect(mm(10), mm(10), W - mm(20), H - mm(20));
      g.lineWidth = mm(0.5); g.strokeRect(mm(14), mm(14), W - mm(28), H - mm(28));
      for (const [cx, cy] of [[mm(14), mm(14)], [W - mm(14), mm(14)], [mm(14), H - mm(14)], [W - mm(14), H - mm(14)]]) { g.fillStyle = a; g.beginPath(); g.arc(cx, cy, mm(2.2), 0, Math.PI * 2); g.fill(); }
    } else if (s.frame === 'modern') {
      g.fillStyle = a; g.fillRect(0, 0, W, mm(6)); g.fillRect(0, H - mm(6), W, mm(6));
      g.strokeStyle = a; g.globalAlpha = 0.5; g.lineWidth = mm(0.4); g.strokeRect(mm(12), mm(12), W - mm(24), H - mm(24)); g.globalAlpha = 1;
    }
  }
  const boxes = [];
  function drawPage(g, W, H, r, { guides = false, forPrint = false } = {}) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    if (s.bg && forPrint && s.bgAlignOnly) { /* 已印好的獎狀紙：只印文字 */ }
    else if (s.bg) { const k = Math.max(W / s.bg.width, H / s.bg.height); g.drawImage(s.bg.source, (W - s.bg.width * k) / 2, (H - s.bg.height * k) / 2, s.bg.width * k, s.bg.height * k); }
    else drawFrame(g, W, H);
    boxes.length = 0;
    s.els.forEach((el, i) => {
      const text = fill(el.text, r), size = pt(el.size), F = FONTS[el.font] || FONTS.kai;
      g.font = `${el.bold ? 700 : 400} ${size}px ${F}`; g.fillStyle = el.color; g.textBaseline = 'top';
      if ('letterSpacing' in g) g.letterSpacing = el.spacing ? `${size * el.spacing}px` : '0px';
      let bx, by, bw, bh;
      if (el.vertical) { // 直書：由右到左
        const colH = mm(el.h), step = size * (1 + (el.spacing || 0)), cols = [];
        for (const para of text.split('\n')) { let col = ''; for (const ch of para) { if ((col.length + 1) * step > colH && col) { cols.push(col); col = ''; } col += ch; } cols.push(col); }
        const colW = size * el.lh, right = mm(el.x);
        g.textAlign = 'center';
        cols.forEach((col, ci) => { const cx = right - colW * ci - size / 2; [...col].forEach((ch, k) => { const rot = /[ー—－…〜~（）()「」『』《》〈〉]/.test(ch); if (rot) { g.save(); g.translate(cx, mm(el.y) + k * step + size / 2); g.rotate(Math.PI / 2); g.fillText(ch, 0, -size / 2); g.restore(); } else g.fillText(ch, cx, mm(el.y) + k * step); }); });
        bw = Math.max(size, colW * cols.length); bh = colH; bx = right - bw; by = mm(el.y);
      } else {
        const lines = wrap(g, text, mm(el.w)), lh = size * el.lh;
        g.textAlign = el.align;
        const ax = mm(el.x);
        lines.forEach((l, k) => g.fillText(l, ax, mm(el.y) + k * lh));
        bw = mm(el.w); bh = Math.max(size, lines.length * lh); by = mm(el.y);
        bx = el.align === 'center' ? ax - bw / 2 : el.align === 'right' ? ax - bw : ax;
      }
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      boxes[i] = { x: bx, y: by, w: bw, h: bh };
      if (guides) { g.save(); g.setLineDash([mm(1.5), mm(1)]); g.strokeStyle = i === s.sel ? 'rgba(31,127,209,.9)' : 'rgba(31,127,209,.25)'; g.lineWidth = mm(i === s.sel ? 0.5 : 0.3); g.strokeRect(bx - mm(1), by - mm(1), bw + mm(2), bh + mm(2)); g.restore(); }
    });
  }

  // ── 預覽與拖曳 ──
  const cv = h('canvas', { class: 'ct-page' });
  let scale = 1, tm;
  function schedule() { clearTimeout(tm); tm = setTimeout(preview, 40); }
  function preview() {
    const [pw, ph] = pageMm(), W = mm(pw), H = mm(ph);
    const boxW = Math.max(240, cv.parentElement?.clientWidth - 24 || 500), maxH = Math.max(360, innerHeight * 0.72);
    scale = Math.min(boxW / W, maxH / H); const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(W * scale * dpr); cv.height = Math.round(H * scale * dpr); cv.style.width = Math.round(W * scale) + 'px'; cv.style.height = Math.round(H * scale) + 'px';
    const g = cv.getContext('2d'); g.scale(scale * dpr, scale * dpr);
    drawPage(g, W, H, table.rows[s.pi] || SAMPLE[0], { guides: true });
    pg.textContent = table.rows.length ? `${s.pi + 1} / ${table.rows.length}　${table.rows[s.pi]?.姓名 || ''}` : '範例資料';
  }
  let drag = null;
  const toPx = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / scale, (e.clientY - b.top) / scale]; };
  cv.addEventListener('pointerdown', e => {
    const [x, y] = toPx(e); const i = boxes.findIndex((b, k) => b && x >= b.x - mm(2) && x <= b.x + b.w + mm(2) && y >= b.y - mm(2) && y <= b.y + b.h + mm(2));
    if (i < 0) return; e.preventDefault(); cv.setPointerCapture(e.pointerId);
    s.sel = i; drag = { x, y, ex: s.els[i].x, ey: s.els[i].y }; renderEditor(); schedule();
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) { const [x, y] = toPx(e); cv.style.cursor = boxes.some(b => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ? 'move' : 'default'; return; }
    const [x, y] = toPx(e), el = s.els[s.sel];
    el.x = Math.round((drag.ex + (x - drag.x) / mm(1)) * 2) / 2; el.y = Math.round((drag.ey + (y - drag.y) / mm(1)) * 2) / 2; schedule();
  });
  cv.addEventListener('pointerup', () => { if (drag) { drag = null; renderEditor(); } });
  const pg = h('span', { class: 'muted', style: { fontSize: '.85rem' } });

  // ── 文字欄位編輯 ──
  const editor = h('div', { class: 'ct-editor' });
  function renderEditor() {
    editor.innerHTML = '';
    const list = h('div', { class: 'ct-list' }, s.els.map((el, i) => h('button', { class: 'chip' + (i === s.sel ? ' on' : ''), onclick: () => { s.sel = i; renderEditor(); schedule(); } }, (el.text.split('\n')[0] || '（空白）').slice(0, 12))),
      h('button', { class: 'chip add', onclick: () => { s.els.push(T('新文字', pageMm()[0] / 2, pageMm()[1] / 2, 120, 16)); s.sel = s.els.length - 1; renderEditor(); schedule(); } }, '＋ 新增文字'));
    editor.append(list);
    const el = s.els[s.sel]; if (!el) return;
    const ta = h('textarea', { rows: 3, oninput: e => { el.text = e.target.value; schedule(); } }, el.text);
    const ins = h('div', { class: 'row', style: { gap: '4px', marginTop: '4px' } }, h('small', { class: 'muted' }, '插入欄位：'), COLUMNS.map(c => h('button', { class: 'btn small', onclick: () => { const p = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, p) + `{${c.key}}` + ta.value.slice(ta.selectionEnd ?? p); el.text = ta.value; ta.focus(); schedule(); } }, c.label)));
    const num = (label, key, min, max, step = 1) => field(label, numberInput(el[key], { min, max, step }, v => { if (Number.isFinite(v)) { el[key] = v; schedule(); } }));
    editor.append(h('div', { class: 'field', style: { marginTop: '10px' } }, h('span', {}, '文字內容'), ta, ins),
      h('div', { class: 'fields' },
        num('字級（pt）', 'size', 6, 120, 0.5),
        field('字型', select([['kai', '楷體'], ['serif', '明體'], ['sans', '黑體']], el.font, v => { el.font = v; schedule(); })),
        field('顏色', h('input', { type: 'color', value: el.color, oninput: e => { el.color = e.target.value; schedule(); } })),
        field('排列', select([['h', '橫書'], ['v', '直書（由右到左）']], el.vertical ? 'v' : 'h', v => { el.vertical = v === 'v'; renderEditor(); schedule(); })),
        el.vertical ? num('欄高（mm）', 'h', 10, 400) : field('對齊', select([['center', '置中'], ['left', '靠左'], ['right', '靠右']], el.align, v => { el.align = v; schedule(); })),
        el.vertical ? null : num('寬度（mm，超過自動換行）', 'w', 10, 400),
        num(el.vertical ? '右邊位置 X（mm）' : '位置 X（mm）', 'x', -50, 450, 0.5), num('位置 Y（mm）', 'y', -50, 450, 0.5),
        num('行距（倍）', 'lh', 1, 3, 0.1), num('字距（字寬倍數）', 'spacing', 0, 2, 0.05),
        h('div', { class: 'field' }, h('span', {}, ' '), checkbox('粗體', el.bold, v => { el.bold = v; schedule(); }))),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { s.els.splice(s.sel, 1); s.sel = Math.max(0, s.sel - 1); renderEditor(); schedule(); } }, '刪除這段文字'),
        h('button', { class: 'btn small', onclick: () => { s.els.push({ ...el, y: el.y + 12 }); s.sel = s.els.length - 1; renderEditor(); schedule(); } }, '複製一份')));
  }

  const bgIn = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { if (s.bg) s.bg.close?.(); s.bg = await decodeImage(f); s.bgName = f.name; bgInfo.textContent = `底圖：${f.name}`; schedule(); } catch (err) { toast(err.message, 'err'); } } });
  const bgInfo = h('small', { class: 'muted' }, '使用內建外框');
  let frameSel;
  const paperSeg = segmented([['p', '直式'], ['l', '橫式']], s.paper, v => { s.paper = v; schedule(); });
  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '範本'),
    select(Object.entries(PRESETS).map(([k, v]) => [k, v.label]), s.preset, v => { loadPreset(v); paperSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.textContent === (s.paper === 'l' ? '橫式' : '直式')))); frameSel.value = s.frame; renderEditor(); schedule(); }),
    h('div', { class: 'fields', style: { marginTop: '10px' } },
      h('div', { class: 'field' }, h('span', {}, 'A4 方向'), paperSeg),
      field('外框', (frameSel = select([['classic', '傳統雙框'], ['modern', '簡約色帶'], ['none', '無']], s.frame, v => { s.frame = v; schedule(); }))),
      field('外框顏色', h('input', { type: 'color', value: s.accent, oninput: e => { s.accent = e.target.value; schedule(); } })),
      h('div', { class: 'field' }, h('span', {}, '自己的底圖（選填）'), h('div', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => bgIn.click() }, '上傳底圖'), h('button', { class: 'btn small', onclick: () => { s.bg = null; bgInfo.textContent = '使用內建外框'; schedule(); } }, '移除'), bgIn), bgInfo)),
    h('div', { class: 'field' }, h('span', {}, ' '), checkbox('底圖只用來對位置（印好的獎狀紙：輸出時只印文字）', s.bgAlignOnly, v => { s.bgAlignOnly = v; }), checkbox('Word 檔附上底圖方便對位（列印前在 Word 刪除）', s.bgInWord, v => { s.bgInWord = v; })),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '套印印好的獎狀紙：把空白獎狀拍照或掃描，按「上傳底圖」→ 在預覽上把文字拖到正確位置 → 下載 Word 或 PDF，直接放獎狀紙列印（選「實際大小」）。建議先用一般紙印一張疊在獎狀上透光檢查。'),
    h('h3', { style: { marginTop: '16px' } }, '文字（點選預覽上的文字可拖曳）'), editor,
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: exportPdf }, '產生全部 PDF…'), h('button', { class: 'btn', onclick: exportWord }, '下載 Word（每人一頁）…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, 'Word 檔中每段文字都在固定位置的無框表格裡，可以直接改字、拖曳微調；字型會用電腦上的標楷體、新細明體或微軟正黑體。'));

  async function exportPdf() {
    const rows = table.rows; if (!rows.length) { toast('請先匯入或輸入名單'); return; }
    const [pw, ph] = pageMm();
    toast('產生中…');
    await saveAsFile(() => pagesToPdf(rows.map(r => ({ wMm: pw, hMm: ph, draw: (g, W, H) => drawPage(g, W, H, r, { forPrint: true }) }))), `${PRESETS[s.preset].label.replace(/（.*/, '')}.pdf`);
  }

  async function exportWord() {
    const rows = table.rows; if (!rows.length) { toast('請先匯入或輸入名單'); return; }
    const [pw, ph] = pageMm(), one = mm(1);
    await saveAsFile(async () => {
      const pages = rows.map(r => {
        const k = 0.05, c = makeCanvas(Math.max(10, mm(pw) * k), Math.max(10, mm(ph) * k)), g = c.getContext('2d'); g.scale(k, k);
        drawPage(g, mm(pw), mm(ph), r); releaseCanvas(c);
        return { items: s.els.map((el, i) => { const b = boxes[i]; const text = fill(el.text, r);
          if (el.vertical) { const wB = b.w / one + 2; return { ...el, text, wMmBox: wB, hMmBox: el.h + 2, leftMm: el.x - wB + 1, y: el.y }; }
          return { ...el, text, wMmBox: el.w, hMmBox: b.h / one, leftMm: b.x / one, y: el.y };
        }) };
      });
      let bgJpg = null;
      if (s.bg && s.bgInWord) {
        const W = Math.round(pw / 25.4 * 150), H = Math.round(ph / 25.4 * 150), c = makeCanvas(W, H), g = c.getContext('2d');
        const kk = Math.max(W / s.bg.width, H / s.bg.height); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(s.bg.source, (W - s.bg.width * kk) / 2, (H - s.bg.height * kk) / 2, s.bg.width * kk, s.bg.height * kk);
        bgJpg = new Uint8Array(await (await canvasToBlob(c, 'image/jpeg', 0.85)).arrayBuffer()); releaseCanvas(c);
      }
      return makeCertDocx(pages, { wMm: pw, hMm: ph, bg: bgJpg });
    }, `${PRESETS[s.preset].label.replace(/（.*/, '')}.docx`);
  }

  root.append(h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '1. 名單'), table.el));
  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '預覽'),
        h('div', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => { if (s.pi > 0) { s.pi--; schedule(); } } }, '‹'), pg, h('button', { class: 'btn small', onclick: () => { if (s.pi < table.rows.length - 1) { s.pi++; schedule(); } } }, '›'))),
      h('div', { class: 'ec-box' }, cv),
      h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '藍色虛線框是文字範圍（只在預覽顯示，不會印出）。'))));
  renderEditor(); schedule();
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });
}
