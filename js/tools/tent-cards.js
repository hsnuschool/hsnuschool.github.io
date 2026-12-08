// 三角桌牌（名牌）批次產生：A4 橫式三折，前後兩面都看得到名字，會議、家長會、座談用
import { h, toolHeader, field, select, rangeInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { makeCanvas, releaseCanvas } from '../core/image.js';
import { createDataTable } from '../core/datatable.js';
import { mm, pagesToPdf, fitFont, FONTS } from '../core/printsheet.js';

const COLUMNS = [
  { key: 'name', label: '姓名', aliases: ['名字', '貴賓', '與會者'] },
  { key: 'title', label: '職稱', aliases: ['職務', '身分', '頭銜'] },
  { key: 'org', label: '單位', aliases: ['班級', '組織', '機關', '學校', '公司'] },
  { key: 'seat', label: '座號', aliases: ['號碼', '編號', '號'] },
];
const SAMPLE = [
  { name: '王大明', title: '會長', org: '家長會' },
  { name: '林美華', title: '副會長', org: '家長會' },
  { name: '陳志強', title: '委員', org: '二年九班家長', seat: '' },
];
const QUICK = {
  parent: { label: '家長會（單位＋職稱在上方）', pos: 'top', top: '{org}　{title}' },
  left: { label: '職稱在左側（校長、主任…）', pos: 'left', top: '{org}｜{title}' },
  seat: { label: '學生座號在左側', pos: 'left', top: '{seat}' },
  name: { label: '只有姓名', pos: 'none', top: '' },
};
const STYLES = [['classic', '經典（上方色帶）'], ['bar', '簡約（左側色條）'], ['plain', '純文字']];

export function render(root, t) {
  const s = { style: 'classic', font: 'sans', accent: '#1f5f99', nameScale: 100, pos: 'top', top: '{org}　{title}', bottom: '', fold: 'equal', baseText: false, seatSuffix: true, pi: 0 };
  root.append(toolHeader(t, { extra: '家長會、座談會、研習用的三角桌牌：一張 A4 橫印、沿虛線摺成三角形，前後兩面都看得到名字。匯入名單一次產生全部。' }));

  let table = null;
  table = createDataTable({ columns: COLUMNS, sample: SAMPLE, templateName: '桌牌名單範本', onChange: rows => { s.pi = Math.min(s.pi, Math.max(0, rows.length - 1)); if (table) schedule(); },
    hint: '只有姓名也可以；職稱、單位會顯示在名字上方的小字（可在右側調整）。' });

  const fill = (tpl, r) => tpl.replace(/\{(\w+)\}/g, (m, k) => { const v = (r[k] || '').trim(); return k === 'seat' && v && s.seatSuffix && /^\d+$/.test(v) ? `${v.padStart(2, '0')} 號` : v; }).replace(/^[\s　]+|[\s　]+$/g, '').replace(/[　 ]{2,}/g, '　');
  // 摺法：三段高度（mm），總高 210
  const panels = () => (s.fold === 'tall' ? [80, 80, 50] : [70, 70, 70]);

  const spaced = name => (name.length <= 3 && /^[\u3400-\u9fff]+$/.test(name) ? [...name].join(' ') : name);
  function drawFace(g, x, y, W, H, r) {
    const F = FONTS[s.font], a = s.accent;
    let top = y;
    if (s.style === 'classic') { g.fillStyle = a; g.fillRect(x, y, W, H * 0.055); top = y + H * 0.055; }
    const padY = H * 0.15, areaT = top + padY, areaB = y + H - padY, areaH = areaB - areaT;
    let L = x + mm(18); const R = x + W - mm(18);
    if (s.style === 'bar') { g.fillStyle = a; g.fillRect(x + mm(14), areaT, mm(3), areaH); L = x + mm(26); }
    const label = s.pos === 'none' ? '' : fill(s.top, r), sub = fill(s.bottom, r), name = spaced((r.name || '').trim());
    const labelColor = s.style === 'plain' ? '#444' : a;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (s.pos === 'left' && label) {
      // 左側抬頭：可用「｜」分兩行
      const lines = label.split(/\s*[｜|]\s*|\n/).filter(Boolean);
      const labW = (R - L) * 0.28, lx = L + labW / 2;
      let ls = Math.min(areaH * (lines.length === 1 ? 0.3 : 0.24), areaH * 0.75 / (lines.length * 1.35));
      g.font = `600 ${ls}px ${F}`;
      while (ls > mm(3) && lines.some(l => g.measureText(l).width > labW)) { ls *= 0.94; g.font = `600 ${ls}px ${F}`; }
      const blockH = lines.length * ls * 1.35, cy = areaT + areaH / 2;
      g.fillStyle = labelColor;
      lines.forEach((l, k) => g.fillText(l, lx, cy - blockH / 2 + ls * 1.35 * (k + 0.5)));
      const dx = L + labW + mm(6);
      g.fillStyle = labelColor; g.globalAlpha = 0.35; g.fillRect(dx, areaT + areaH * 0.12, mm(0.6), areaH * 0.76); g.globalAlpha = 1;
      const nL = dx + mm(8), nW = R - nL, ncx = nL + nW / 2;
      const nameMax = areaH * (sub ? 0.6 : 0.78) * s.nameScale / 100;
      const ns = fitFont(g, name, nW, nameMax, areaH * 0.2, 700, F);
      const subS = sub ? Math.max(mm(3.5), ns * 0.3) : 0, gap = sub ? subS * 0.9 : 0;
      const tot = ns + (sub ? gap + subS : 0); let yy = areaT + (areaH - tot) / 2;
      g.fillStyle = '#111'; g.fillText(name, ncx, yy + ns / 2); yy += ns + gap;
      if (sub) { fitFont(g, sub, nW, subS, subS * 0.5, 400, F); g.fillStyle = '#555'; g.fillText(sub, ncx, yy + subS / 2); }
      return;
    }
    // 小字在上方
    const cx = (L + R) / 2, w = R - L;
    const nameMax = areaH * (label && sub ? 0.54 : label || sub ? 0.64 : 0.8) * s.nameScale / 100;
    const ns = fitFont(g, name, w, nameMax, areaH * 0.2, 700, F);
    const ls = label ? Math.max(mm(4), ns * 0.32) : 0, subS = sub ? Math.max(mm(3.5), ns * 0.28) : 0;
    const gap1 = label ? ls * 0.95 : 0, gap2 = sub ? subS * 0.95 : 0;
    const tot = (label ? ls + gap1 : 0) + ns + (sub ? gap2 + subS : 0);
    let yy = areaT + (areaH - tot) / 2;
    if (label) { fitFont(g, label, w, ls, ls * 0.5, 600, F); g.fillStyle = labelColor; g.fillText(label, cx, yy + ls / 2); yy += ls + gap1; }
    g.font = `700 ${ns}px ${F}`; g.fillStyle = '#111'; g.fillText(name, cx, yy + ns / 2); yy += ns + gap2;
    if (sub) { fitFont(g, sub, w, subS, subS * 0.5, 400, F); g.fillStyle = '#555'; g.fillText(sub, cx, yy + subS / 2); }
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

  const topIn = h('input', { type: 'text', value: s.top, oninput: e => { s.top = e.target.value; schedule(); } });
  const posSel = select([['top', '名字上方'], ['left', '名字左側'], ['none', '不顯示']], s.pos, v => { s.pos = v; schedule(); });
  const quickSel = select(Object.entries(QUICK).map(([k, v]) => [k, v.label]), 'parent', k => { const q = QUICK[k]; s.pos = q.pos; s.top = q.top; posSel.value = q.pos; topIn.value = q.top; schedule(); });
  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '樣式'),
    h('div', { class: 'fields' },
      field('版型', select(STYLES, s.style, v => { s.style = v; schedule(); })),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體']], s.font, v => { s.font = v; schedule(); })),
      field('主色', h('input', { type: 'color', value: s.accent, oninput: e => { s.accent = e.target.value; schedule(); } })),
      h('div', { class: 'field' }, h('span', {}, '名字大小'), rangeInput(s.nameScale, 60, 130, 5, v => { s.nameScale = v; schedule(); }, v => v + '%')),
      h('div', { class: 'field wide' }, h('span', {}, '常用格式'), quickSel),
      h('div', { class: 'field' }, h('span', {}, '抬頭位置'), posSel),
      field('抬頭文字', topIn, { wide: true }),
      field('名字下方小字（選填）', h('input', { type: 'text', value: s.bottom, placeholder: '例如：115 學年度第一次家長代表大會', oninput: e => { s.bottom = e.target.value; schedule(); } }), { wide: true }),
      field('摺法', select([['equal', '三等分（正三角形，最常見）'], ['tall', '高一點（8 + 8 + 5 公分）']], s.fold, v => { s.fold = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('底座印上摺法提示', s.baseText, v => { s.baseText = v; schedule(); }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '抬頭可用 {org}（單位）、{title}（職稱）、{seat}（座號，會顯示成「05 號」），也可以直接打固定文字，例如「校長」。放在左側時，用「｜」分成兩行，例如 {org}｜{title}。兩、三個字的中文名字會自動加大字距。'),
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
