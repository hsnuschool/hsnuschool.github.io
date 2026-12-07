// 印刷尺寸、單位與 DPI 換算，色彩代碼互轉
import { h, toolHeader, field, select, numberInput, toast } from '../core/ui.js';
import { hexToRgb, rgbToHex, rgbToHsl, hslToRgb, rgbToCmyk, cmykToRgb, readableOn } from '../core/color.js';
import { decodeImage } from '../core/image.js';

export const PAPERS = [['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148], ['B4（JIS）', 257, 364], ['B5（JIS）', 182, 257], ['Letter', 215.9, 279.4], ['4×6 相片', 101.6, 152.4], ['名片', 90, 54]];
export const mmToPx = (mm, dpi) => Math.round(mm / 25.4 * dpi);
const fmt = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString();

export function render(root, t) {
  root.append(toolHeader(t, { extra: '紙張尺寸、公分／英吋／像素換算、列印需要多少解析度，以及 RGB、HEX、HSL、CMYK 色碼互轉。' }));

  // ── 紙張尺寸表 ──
  let dpi = 300;
  const tbody = h('tbody');
  const drawTable = () => {
    tbody.innerHTML = '';
    for (const [n, w, hh] of PAPERS) tbody.append(h('tr', {}, h('td', {}, h('b', {}, n)), h('td', {}, `${fmt(w / 10)} × ${fmt(hh / 10)} cm`), h('td', {}, `${fmt(w / 25.4, 2)} × ${fmt(hh / 25.4, 2)} in`), h('td', { style: { whiteSpace: 'nowrap' } }, `${mmToPx(w, dpi).toLocaleString()} × ${mmToPx(hh, dpi).toLocaleString()} px`)));
  };
  const paperPanel = h('div', { class: 'panel' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '紙張尺寸對照'),
      h('label', { class: 'row' }, h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '像素以'), select([[72, '72 DPI（螢幕）'], [150, '150 DPI（一般列印）'], [200, '200 DPI'], [300, '300 DPI（高品質印刷）'], [600, '600 DPI']], dpi, v => { dpi = +v; drawTable(); }), h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '計算'))),
    h('div', { style: { overflowX: 'auto', marginTop: '10px' } }, h('table', { class: 'simple' }, h('tr', {}, h('th', {}, '紙張'), h('th', {}, '公分'), h('th', {}, '英吋'), h('th', {}, '像素')), tbody)));
  drawTable();

  // ── 單位換算 ──
  const u = { val: 10, unit: 'cm', dpi: 300 };
  const uOut = h('div', { class: 'stat-grid' });
  const unitCalc = () => {
    const mm = { mm: 1, cm: 10, in: 25.4, px: 25.4 / u.dpi, pt: 25.4 / 72 }[u.unit] * (u.val || 0);
    uOut.innerHTML = '';
    for (const [l, v] of [['公釐 mm', fmt(mm, 2)], ['公分 cm', fmt(mm / 10, 3)], ['英吋 in', fmt(mm / 25.4, 3)], [`像素 px（${u.dpi} DPI）`, Math.round(mm / 25.4 * u.dpi).toLocaleString()], ['點 pt', fmt(mm / 25.4 * 72, 1)]]) uOut.append(h('div', { class: 'stat' }, h('b', {}, v), h('span', {}, l)));
  };
  const unitPanel = h('div', { class: 'panel' }, h('h3', {}, '單位換算'),
    h('div', { class: 'fields' },
      field('數值', numberInput(u.val, { step: 'any' }, v => { u.val = v; unitCalc(); })),
      field('單位', select([['cm', '公分'], ['mm', '公釐'], ['in', '英吋'], ['px', '像素'], ['pt', '點（字級）']], u.unit, v => { u.unit = v; unitCalc(); })),
      field('DPI', numberInput(u.dpi, { min: 1 }, v => { u.dpi = v || 300; unitCalc(); }))),
    h('div', { style: { marginTop: '12px' } }, uOut));
  unitCalc();

  // ── 圖片可印多大 ──
  const p = { w: 4000, h: 3000 };
  const pOut = h('div', { class: 'note' });
  const pxCalc = () => {
    const rows = [[300, '高品質印刷、作品集'], [200, '一般相片'], [150, '海報、遠看'], [100, '大型輸出']].map(([d, l]) => `${d} DPI（${l}）：${fmt(p.w / d * 2.54)} × ${fmt(p.h / d * 2.54)} cm`);
    const fitPaper = PAPERS.slice(0, 7).find(([, w, hh]) => mmToPx(Math.min(w, hh), 300) <= Math.min(p.w, p.h) && mmToPx(Math.max(w, hh), 300) <= Math.max(p.w, p.h));
    pOut.innerHTML = '';
    pOut.append(...rows.map(r => h('div', {}, r)), h('div', { style: { marginTop: '6px', fontWeight: 600, color: 'var(--text)' } }, fitPaper ? `以 300 DPI 計，最大可印 ${fitPaper[0]}` : '以 300 DPI 計，尺寸小於 A6，建議降低 DPI 或使用較大的原始圖檔'));
  };
  const pwIn = numberInput(p.w, { min: 1 }, v => { p.w = v || 1; pxCalc(); }), phIn = numberInput(p.h, { min: 1 }, v => { p.h = v || 1; pxCalc(); });
  const pxPanel = h('div', { class: 'panel' }, h('h3', {}, '這張圖片能印多大？'),
    h('div', { class: 'fields' }, field('寬（像素）', pwIn), field('高（像素）', phIn),
      h('label', { class: 'field' }, h('span', {}, '或直接讀取圖片'), h('input', { type: 'file', accept: 'image/*,.heic', onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const im = await decodeImage(f); p.w = im.width; p.h = im.height; pwIn.value = p.w; phIn.value = p.h; im.close(); pxCalc(); } catch (err) { toast(err.message, 'err'); }
      } }))),
    h('div', { style: { marginTop: '10px' } }, pOut));
  pxCalc();

  // ── 色彩換算 ──
  const swatch = h('div', { class: 'swatch-big' });
  const inputs = { hex: h('input', { type: 'text' }), rgb: h('input', { type: 'text' }), hsl: h('input', { type: 'text' }), cmyk: h('input', { type: 'text' }) };
  const picker = h('input', { type: 'color', value: '#1F7FD1' });
  let rgb = [31, 127, 209];
  const setRgb = (v, from) => {
    rgb = v.map(x => Math.max(0, Math.min(255, Math.round(x))));
    const hex = rgbToHex(...rgb);
    swatch.style.background = hex; swatch.style.color = readableOn(...rgb); swatch.textContent = hex;
    if (from !== 'hex') inputs.hex.value = hex;
    if (from !== 'rgb') inputs.rgb.value = rgb.join(', ');
    if (from !== 'hsl') inputs.hsl.value = rgbToHsl(...rgb).join(', ');
    if (from !== 'cmyk') inputs.cmyk.value = rgbToCmyk(...rgb).join(', ');
    if (from !== 'picker') picker.value = hex;
  };
  const nums = s => (s.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  inputs.hex.addEventListener('input', () => { const v = hexToRgb(inputs.hex.value); if (v) setRgb(v, 'hex'); });
  inputs.rgb.addEventListener('input', () => { const v = nums(inputs.rgb.value); if (v.length === 3) setRgb(v, 'rgb'); });
  inputs.hsl.addEventListener('input', () => { const v = nums(inputs.hsl.value); if (v.length === 3) setRgb(hslToRgb(...v), 'hsl'); });
  inputs.cmyk.addEventListener('input', () => { const v = nums(inputs.cmyk.value); if (v.length === 4) setRgb(cmykToRgb(...v), 'cmyk'); });
  picker.addEventListener('input', () => setRgb(hexToRgb(picker.value), 'picker'));
  const colorPanel = h('div', { class: 'panel' }, h('h3', {}, '色彩代碼互轉'),
    h('div', { class: 'layout-2' }, h('div', {}, swatch, h('div', { style: { marginTop: '8px' } }, picker)),
      h('div', { class: 'fields', style: { gridTemplateColumns: '1fr' } }, field('HEX', inputs.hex), field('RGB（0–255）', inputs.rgb), field('HSL（色相、飽和、亮度）', inputs.hsl), field('CMYK（%）', inputs.cmyk, { hint: '⚠ CMYK 為數學近似值，未經色彩管理，正式印刷請以印刷廠色票與 ICC 設定為準。' }))));
  setRgb(rgb);

  root.append(paperPanel, h('div', { class: 'layout-2' }, unitPanel, pxPanel), colorPanel);
}
