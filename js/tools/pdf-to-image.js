import { h, toolHeader, field, segmented, select, rangeInput } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPdfjs, PDF_DOC_OPTS } from '../core/loader.js';
import { canvasToBlob, makeCanvas, releaseCanvas } from '../core/image.js';
import { parseRanges } from './pdf-split.js';

export const MAX_PIXELS = 16e6; // iPhone Safari 的畫布上限約 16.7M 像素

export async function openPdfjs(file) {
  const pdfjs = await getPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ ...PDF_DOC_OPTS, data });
  try {
    const doc = await task.promise;
    doc.close = () => { try { task.destroy(); } catch { } };
    return doc;
  } catch (e) {
    try { task.destroy(); } catch { }
    if (e && e.name === 'PasswordException') throw new Error('檔案有密碼保護，請先解除密碼');
    throw new Error('無法讀取此 PDF');
  }
}

export async function renderPage(page, scale, background = '#ffffff') {
  let vp = page.getViewport({ scale });
  if (vp.width * vp.height > MAX_PIXELS) { scale *= Math.sqrt(MAX_PIXELS / (vp.width * vp.height)); vp = page.getViewport({ scale }); }
  const c = makeCanvas(vp.width, vp.height);
  const g = c.getContext('2d');
  g.fillStyle = background; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp, canvas: c }).promise;
  return c;
}

export function render(root, t) {
  const s = { format: 'jpg', dpi: 150, quality: 0.9, pages: '' };
  root.append(toolHeader(t, { extra: '把 PDF 每一頁轉成 JPG 或 PNG 圖片，可選擇解析度與頁碼範圍。' }));
  root.append(h('div', { class: 'panel' }, h('h3', {}, '輸出設定'),
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, h('span', {}, '格式'), segmented([['jpg', 'JPG'], ['png', 'PNG']], s.format, v => { s.format = v; })),
      field('解析度', select([[72, '72 DPI（螢幕瀏覽、最小）'], [150, '150 DPI（一般使用）'], [200, '200 DPI（清晰）'], [300, '300 DPI（列印）']], s.dpi, v => { s.dpi = +v; })),
      h('div', { class: 'field' }, h('span', {}, 'JPG 畫質'), rangeInput(s.quality, 0.5, 1, 0.01, v => { s.quality = v; }, v => Math.round(v * 100) + '%')),
      field('頁碼範圍（空白 = 全部）', h('input', { type: 'text', placeholder: '例如 1-3, 5', oninput: e => { s.pages = e.target.value; } }))),
    h('p', { class: 'muted', style: { fontSize: '.85rem', marginTop: '10px' } }, '頁數多或解析度高時會比較久，會一頁一頁處理以免手機當機。')));

  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '可一次選多份 PDF', defaultPattern: '{name}{n}', zipName: 'PDF轉圖片.zip', showSaving: false,
    filter: f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
    process: async (file, ctx) => {
      const doc = await openPdfjs(file);
      try {
        const total = doc.numPages;
        const list = s.pages.trim() ? parseRanges(s.pages, total).flat() : [...Array(total).keys()];
        const digits = String(total).length;
        const outs = [];
        for (let k = 0; k < list.length; k++) {
          if (ctx.signal.aborted) throw new DOMException('取消', 'AbortError');
          const page = await doc.getPage(list[k] + 1);
          const c = await renderPage(page, s.dpi / 72);
          const type = s.format === 'png' ? 'image/png' : 'image/jpeg';
          const blob = await canvasToBlob(c, type, s.quality);
          releaseCanvas(c);
          page.cleanup();
          outs.push({ name: ctx.outName(s.format, `_${String(list[k] + 1).padStart(digits, '0')}`), blob });
          ctx.progress((k + 1) / list.length);
        }
        ctx.note(`共轉出 ${outs.length} 頁`);
        return outs;
      } finally { doc.close(); }
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
