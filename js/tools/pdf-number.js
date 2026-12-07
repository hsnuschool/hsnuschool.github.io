// PDF 加頁碼、文字浮水印、圖片／Logo 浮水印（原有文字與向量內容保留）
import { h, toolHeader, field, select, numberInput, rangeInput, checkbox, toast } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPDFLib } from '../core/loader.js';
import { loadPdf } from './pdf-merge.js';
import { textToPng, visualSize, drawVisual, anchorPos } from '../core/pdf-draw.js';
import { decodeImage, canvasToBlob, makeCanvas, releaseCanvas } from '../core/image.js';

const MM = 72 / 25.4;
export const NUM_FORMATS = [['{n}', '1'], ['{n} / {t}', '1 / 10'], ['- {n} -', '- 1 -'], ['第 {n} 頁', '第 1 頁'], ['第 {n} 頁，共 {t} 頁', '第 1 頁，共 10 頁'], ['Page {n}', 'Page 1'], ['Page {n} of {t}', 'Page 1 of 10']];

export function render(root, t) {
  const s = {
    num: true, fmt: '{n} / {t}', pos: 'bc', size: 10, start: 1, skipFirst: false, color: '#333333', margin: 10,
    wm: false, wmKind: 'text', text: '僅供校內使用', wmSize: 48, wmColor: '#888888', opacity: 0.25, angle: 30, tile: false, logoScale: 30, wmPos: 'mc',
  };
  let logo = null;
  root.append(toolHeader(t, { extra: '幫 PDF 加上頁碼、文字或 Logo 浮水印，可批次處理多份。原本的文字、連結與向量內容都會保留。' }));

  const posOpts = [['bl', '左下'], ['bc', '下方置中'], ['br', '右下'], ['tl', '左上'], ['tc', '上方置中'], ['tr', '右上']];
  const numBox = h('div', { class: 'fields' },
    field('格式', select(NUM_FORMATS.map(([v, l]) => [v, l]), s.fmt, v => { s.fmt = v; })),
    field('位置', select(posOpts, s.pos, v => { s.pos = v; })),
    field('字體大小（pt）', numberInput(s.size, { min: 6, max: 36 }, v => { s.size = v || 10; })),
    field('起始號碼', numberInput(s.start, { min: 0 }, v => { s.start = v | 0; })),
    field('距離邊緣（mm）', numberInput(s.margin, { min: 3, max: 40 }, v => { s.margin = v || 10; })),
    field('顏色', h('input', { type: 'color', value: s.color, oninput: e => { s.color = e.target.value; } })),
    h('div', { class: 'field wide' }, checkbox('封面不加頁碼（從第 2 頁開始顯示，編號仍從封面算起）', s.skipFirst, v => { s.skipFirst = v; })));

  const logoInfo = h('small', { class: 'muted' }, '建議使用透明背景 PNG');
  const textWm = h('div', { class: 'fields' },
    field('浮水印文字（可換行）', h('textarea', { rows: 2, style: { minHeight: '60px' }, oninput: e => { s.text = e.target.value; } }, s.text), { wide: true }),
    field('字體大小（pt）', numberInput(s.wmSize, { min: 8, max: 200 }, v => { s.wmSize = v || 48; })),
    field('顏色', h('input', { type: 'color', value: s.wmColor, oninput: e => { s.wmColor = e.target.value; } })),
    h('div', { class: 'field' }, h('span', {}, '角度'), rangeInput(s.angle, -90, 90, 5, v => { s.angle = v; }, v => v + '°')));
  const logoWm = h('div', { class: 'fields hidden' },
    h('label', { class: 'field wide' }, h('span', {}, 'Logo／圖片'), h('input', { type: 'file', accept: 'image/*', onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      try { if (logo) logo.close(); logo = await decodeImage(f); logoInfo.textContent = `${f.name}（${logo.width}×${logo.height}）`; } catch (err) { toast(err.message, 'err'); }
    } }), logoInfo),
    h('div', { class: 'field' }, h('span', {}, 'Logo 寬度（頁面寬度的 %）'), rangeInput(s.logoScale, 5, 90, 1, v => { s.logoScale = v; }, v => v + '%')));
  const wmBox = h('div', { class: 'hidden' },
    h('div', { class: 'row', style: { marginBottom: '10px' } }, select([['text', '文字浮水印'], ['image', '圖片／Logo 浮水印']], s.wmKind, v => { s.wmKind = v; textWm.classList.toggle('hidden', v !== 'text'); logoWm.classList.toggle('hidden', v !== 'image'); })),
    textWm, logoWm,
    h('div', { class: 'fields', style: { marginTop: '12px' } },
      h('div', { class: 'field' }, h('span', {}, '透明度'), rangeInput(s.opacity, 0.05, 1, 0.05, v => { s.opacity = v; }, v => Math.round(v * 100) + '%')),
      field('位置', select([['mc', '頁面中央'], ['tc', '上方'], ['bc', '下方'], ['tl', '左上'], ['tr', '右上'], ['bl', '左下'], ['br', '右下']], s.wmPos, v => { s.wmPos = v; })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('滿版重複排列', s.tile, v => { s.tile = v; }))));

  const numToggle = checkbox('加上頁碼', s.num, v => { s.num = v; numBox.classList.toggle('hidden', !v); });
  const wmToggle = checkbox('加上浮水印', s.wm, v => { s.wm = v; wmBox.classList.toggle('hidden', !v); });
  root.append(h('div', { class: 'layout-2' },
    h('div', { class: 'panel' }, numToggle, h('div', { style: { marginTop: '10px' } }, numBox)),
    h('div', { class: 'panel' }, wmToggle, h('div', { style: { marginTop: '10px' } }, wmBox))));

  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '可一次處理多份 PDF', zipName: 'PDF頁碼浮水印.zip', showSaving: false,
    filter: f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
    validate: () => (!s.num && !s.wm ? '請至少勾選「加上頁碼」或「加上浮水印」' : s.wm && s.wmKind === 'image' && !logo ? '請先選擇 Logo 圖片' : s.wm && s.wmKind === 'text' && !s.text.trim() ? '請輸入浮水印文字' : ''),
    process: async (file, ctx) => {
      const PDFLib = await getPDFLib();
      const doc = await loadPdf(PDFLib, file);
      const pages = doc.getPages(), total = pages.length + s.start - 1;
      // 浮水印圖片只嵌入一次，所有頁面共用
      let wmImg = null, wmW = 0, wmH = 0;
      if (s.wm) {
        if (s.wmKind === 'text') { const r = await textToPng(s.text, { sizePt: s.wmSize, color: s.wmColor, bold: true, angle: s.angle }); wmImg = await doc.embedPng(r.bytes); wmW = r.wPt; wmH = r.hPt; }
        else {
          const c = makeCanvas(logo.width, logo.height); c.getContext('2d').drawImage(logo.source, 0, 0);
          const b = await canvasToBlob(c, 'image/png'); releaseCanvas(c);
          wmImg = await doc.embedPng(new Uint8Array(await b.arrayBuffer()));
        }
      }
      for (let i = 0; i < pages.length; i++) {
        if (ctx.signal.aborted) throw new DOMException('取消', 'AbortError');
        const page = pages[i], vs = visualSize(page);
        if (s.wm && wmImg) {
          let w = wmW, hh = wmH;
          if (s.wmKind === 'image') { w = vs.w * s.logoScale / 100; hh = w * logo.height / logo.width; }
          if (s.tile) {
            const gx = w * 1.6, gy = hh * 2.2;
            for (let y = -hh, row = 0; y < vs.h + hh; y += gy, row++) for (let x = -w + (row % 2 ? gx / 2 : 0); x < vs.w + w; x += gx) drawVisual(PDFLib, page, wmImg, x, y, w, hh, s.opacity);
          } else { const p = anchorPos(s.wmPos, vs.w, vs.h, w, hh, 15 * MM); drawVisual(PDFLib, page, wmImg, p.x, p.y, w, hh, s.opacity); }
        }
        if (s.num && !(s.skipFirst && i === 0)) {
          const label = s.fmt.replace('{n}', i + s.start).replace('{t}', total);
          const r = await textToPng(label, { sizePt: s.size, color: s.color });
          const img = await doc.embedPng(r.bytes);
          const p = anchorPos(s.pos[0] === 't' ? 't' + s.pos[1] : 'b' + s.pos[1], vs.w, vs.h, r.wPt, r.hPt, s.margin * MM);
          drawVisual(PDFLib, page, img, p.x, p.y, r.wPt, r.hPt, 1);
        }
        ctx.progress((i + 1) / pages.length);
      }
      const bytes = await doc.save({ useObjectStreams: true });
      ctx.note(`共 ${pages.length} 頁`);
      return [{ name: ctx.outName('pdf'), blob: new Blob([bytes], { type: 'application/pdf' }) }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
