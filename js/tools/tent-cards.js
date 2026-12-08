// 三角桌牌（名牌）批次產生：A4 橫式三折，前後兩面都看得到名字，會議、家長會、座談用
import { h, toolHeader, field, select, rangeInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { makeCanvas, releaseCanvas } from '../core/image.js';
import { createDataTable } from '../core/datatable.js';
import { mm, pagesToPdf, fitFont, FONTS } from '../core/printsheet.js';

const COLUMNS = [
  { key: 'name', label: '姓名', aliases: ['名字', '貴賓', '與會者'] },
  { key: 'title', label: '職稱', aliases: ['職務', '身分', '頭銜'] },
  { key: 'org', label: '單位', aliases: ['班級', '組織', '機關', '學校', '公司'] },
];
const SAMPLE = [
  { name: '王大明', title: '會長', org: '家長會' },
  { name: '林美華', title: '副會長', org: '家長會' },
  { name: '陳志強', title: '委員', org: '二年九班家長' },
];
const STYLES = [['classic', '經典（上方色帶）'], ['bar', '簡約（左側色條）'], ['plain', '純文字']];

export function render(root, t) {
  const s = { style: 'classic', font: 'sans', accent: '#1f5f99', nameScale: 100, top: '{org}　{title}', bottom: '', fold: 'equal', baseText: false, pi: 0 };
  root.append(toolHeader(t, { extra: '家長會、座談會、研習用的三角桌牌：一張 A4 橫印、沿虛線摺成三角形，前後兩面都看得到名字。匯入名單一次產生全部。' }));

  let table = null;
  table = createDataTable({ columns: COLUMNS, sample: SAMPLE, templateName: '桌牌名單範本', onChange: rows => { s.pi = Math.min(s.pi, Math.max(0, rows.length - 1)); if (table) schedule(); },
    hint: '只有姓名也可以；職稱、單位會顯示在名字上方的小字（可在右側調整）。' });

  const fill = (tpl, r) => tpl.replace(/\{(\w+)\}/g, (m, k) => (r[k] || '').trim()).replace(/^[\s　]+|[\s　]+$/g, '').replace(/[　 ]{2,}/g, '　');
  // 摺法：三段高度（mm），總高 210
  const panels = () => (s.fold === 'tall' ? [80, 80, 50] : [70, 70, 70]);

  function drawFace(g, x, y, W, H, r) {
    const F = FONTS[s.font], a = s.accent, pad = H * 0.1;
    let top = y, left = x, innerW = W;
    if (s.style === 'classic') { g.fillStyle = a; g.fillRect(x, y, W, H * 0.1); top = y + H * 0.1; }
    if (s.style === 'bar') { g.fillStyle = a; g.fillRect(x + mm(14), y + H * 0.2, mm(3.5), H * 0.6); left = x + mm(10); innerW = W - mm(10); }
    const cx = left + innerW / 2, availH = y + H - top;
    const small = fill(s.top, r), bottom = fill(s.bottom, r), name = (r.name || '').trim();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const nameMax = availH * 0.52 * s.nameScale / 100;
    const nameSize = fitFont(g, name.length <= 3 ? [...name].join(' ') : name, innerW - mm(40), nameMax, availH * 0.15, 700, F);
    const smallSize = Math.min(availH * 0.15, nameMax * 0.38);
    const blockH = (small ? smallSize * 1.5 : 0) + nameSize + (bottom ? smallSize * 1.5 : 0);
    let yy = top + (availH - blockH) / 2;
    if (small) { fitFont(g, small, innerW - mm(30), smallSize, smallSize * 0.5, 500, F); g.fillStyle = s.style === 'plain' ? '#333' : a; g.fillText(small, cx, yy + smallSize * 0.6); yy += smallSize * 1.5; }
    g.font = `700 ${nameSize}px ${F}`; g.fillStyle = '#111';
    g.fillText(name.length <= 3 ? [...name].join(' ') : name, cx, yy + nameSize / 2); yy += nameSize;
    if (bottom) { fitFont(g, bottom, innerW - mm(30), smallSize * 0.85, smallSize * 0.4, 400, F); g.fillStyle = '#555'; g.fillText(bottom, cx, yy + smallSize * 0.9); }
    void pad;
  }
  function drawPage(g, W, H, r) {
    const [p1, p2, p3] = panels().map(mm);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    // 上段：背面（倒過來）
    g.save(); g.translate(W, p1); g.rotate(Math.PI); drawFace(g, 0, 0, W, p1, r); g.restore();
    // 中段：正面
    drawFace(g, 0, p1, W, p2, r);
    // 下段：底座
    if (s.baseText) { g.fillStyle = '#aaa'; g.font = `400 ${mm(4)}px ${FONTS.sans}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('（底座：摺到內側，可用膠帶黏住固定）', W / 2, p1 + p2 + p3 / 2); }
    // 摺線
    g.save(); g.setLineDash([mm(3), mm(2)]); g.strokeStyle = '#9aa3ad'; g.lineWidth = mm(0.3);
    for (const yy of [p1, p1 + p2]) { g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke(); }
    g.restore();
    g.fillStyle = '#9aa3ad'; g.font = `400 ${mm(2.6)}px ${FONTS.sans}`; g.textAlign = 'left'; g.textBaseline = 'bottom';
    g.fillText('沿虛線摺', mm(8), p1 - mm(1)); g.fillText('沿虛線摺', mm(8), p1 + p2 - mm(1));
  }

  // ── 預覽 ──
  const cv = h('canvas', { class: 'ct-page' }), cv3 = h('canvas', { class: 'ct-page' });
  const pg = h('span', { class: 'muted', style: { fontSize: '.85rem' } });
  let tm; function schedule() { clearTimeout(tm); tm = setTimeout(preview, 40); }
  function preview() {
    const W = mm(297), H = mm(210), r = table.rows[s.pi] || SAMPLE[0];
    const boxW = Math.max(240, (cv.parentElement?.clientWidth || 520) - 24), sc = boxW / W, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(W * sc * dpr); cv.height = Math.round(H * sc * dpr); cv.style.width = Math.round(W * sc) + 'px'; cv.style.height = Math.round(H * sc) + 'px';
    const g = cv.getContext('2d'); g.scale(sc * dpr, sc * dpr); drawPage(g, W, H, r);
    // 立起來的樣子（只畫正面）
    const fh = mm(panels()[1]), sc2 = Math.min(1, boxW * 0.8 / W);
    cv3.width = Math.round(W * sc2 * dpr); cv3.height = Math.round(fh * sc2 * dpr); cv3.style.width = Math.round(W * sc2) + 'px'; cv3.style.height = Math.round(fh * sc2) + 'px';
    const g3 = cv3.getContext('2d'); g3.scale(sc2 * dpr, sc2 * dpr); g3.fillStyle = '#fff'; g3.fillRect(0, 0, W, fh); drawFace(g3, 0, 0, W, fh, r);
    pg.textContent = table.rows.length ? `${s.pi + 1} / ${table.rows.length}` : '範例';
  }

  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '樣式'),
    h('div', { class: 'fields' },
      field('版型', select(STYLES, s.style, v => { s.style = v; schedule(); })),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體']], s.font, v => { s.font = v; schedule(); })),
      field('主色', h('input', { type: 'color', value: s.accent, oninput: e => { s.accent = e.target.value; schedule(); } })),
      h('div', { class: 'field' }, h('span', {}, '名字大小'), rangeInput(s.nameScale, 60, 130, 5, v => { s.nameScale = v; schedule(); }, v => v + '%')),
      field('名字上方小字', h('input', { type: 'text', value: s.top, oninput: e => { s.top = e.target.value; schedule(); } }), { wide: true }),
      field('名字下方小字（選填）', h('input', { type: 'text', value: s.bottom, placeholder: '例如：115 學年度第一次家長代表大會', oninput: e => { s.bottom = e.target.value; schedule(); } }), { wide: true }),
      field('摺法', select([['equal', '三等分（正三角形，最常見）'], ['tall', '高一點（8 + 8 + 5 公分）']], s.fold, v => { s.fold = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('底座印上摺法提示', s.baseText, v => { s.baseText = v; schedule(); }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '小字可用 {org}（單位）、{title}（職稱）、{name}（姓名），也可以直接打固定文字。兩個字或三個字的名字會自動加大字距。'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: async () => {
      if (!table.rows.length) { toast('請先匯入或輸入名單'); return; }
      toast('產生中…');
      await saveAsFile(() => pagesToPdf(table.rows.map(r => ({ wMm: 297, hMm: 210, draw: (g, W, H) => drawPage(g, W, H, r) }))), '三角桌牌.pdf');
    } }, '產生全部 PDF…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '列印：A4 橫向、實際大小。建議用 200 磅以上的厚紙或西卡紙，摺好後底座用膠帶固定。'));

  root.append(h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '1. 名單'), table.el));
  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, 'A4 列印版面'),
        h('div', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => { if (s.pi > 0) { s.pi--; schedule(); } } }, '‹'), pg, h('button', { class: 'btn small', onclick: () => { if (s.pi < table.rows.length - 1) { s.pi++; schedule(); } } }, '›'))),
      h('div', { class: 'ec-box' }, cv),
      h('h3', { style: { marginTop: '14px' } }, '摺好後從正面看'), h('div', { class: 'ec-box' }, cv3),
      h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '上段是背面（印出來是倒的，摺起來就是正的），下段是底座。'))));
  schedule();
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });
  void makeCanvas; void releaseCanvas;
}
