import { h, toolHeader, sanitizeName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPDFLib } from '../core/loader.js';

export async function loadPdf(PDFLib, file) {
  const bytes = await file.arrayBuffer();
  try {
    return await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (/encrypt/i.test(e.message)) throw new Error(`「${file.name}」有密碼保護，請先解除密碼再處理`);
    throw new Error(`「${file.name}」無法讀取，可能不是有效的 PDF`);
  }
}

export function render(root, t) {
  let outName = '合併文件';
  root.append(toolHeader(t, { extra: '把多份 PDF 依照清單順序合併成一份。可用 ↑ ↓ 調整順序，原有文字、連結與向量內容都會保留。' }));
  root.append(h('div', { class: 'panel' }, h('label', { class: 'field' }, h('span', {}, '合併後檔名'), h('input', { type: 'text', value: outName, oninput: e => { outName = e.target.value; } }))));
  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '選擇兩份以上 PDF，依清單由上到下合併', sortable: true, naming: false, startLabel: '合併 PDF',
    filter: f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
    validate: files => files.length < 2 ? '請至少加入兩份 PDF' : '',
    combine: async (files, ctx) => {
      const PDFLib = await getPDFLib();
      const out = await PDFLib.PDFDocument.create();
      let pages = 0;
      for (let i = 0; i < files.length; i++) {
        if (ctx.isCancelled()) throw new DOMException('取消', 'AbortError');
        const src = await loadPdf(PDFLib, files[i]);
        const copied = await out.copyPages(src, src.getPageIndices());
        copied.forEach(p => out.addPage(p));
        pages += copied.length;
        ctx.itemProgress(i, 1);
        ctx.progress((i + 1) / (files.length + 1));
      }
      const bytes = await out.save({ useObjectStreams: true });
      return [{ name: sanitizeName(outName || '合併文件') + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }), pages }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
