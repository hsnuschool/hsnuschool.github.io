// PDF 文字擷取與 OCR：文字型 PDF 直接取出文字；掃描頁自動用本機 OCR 辨識
import { h, toolHeader, field, select, checkbox, toast, splitName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPdfjs, PDF_DOC_OPTS } from '../core/loader.js';
import { makeDocx } from '../core/docx-lite.js';
import { recognize, prepCanvas, OCR_LANGS, stopOcr } from '../core/ocr.js';

// 依座標把文字項目組成行
export function textFromItems(items) {
  const lines = []; let cur = '', lastY = null, lastX = null, lastH = 10;
  for (const it of items) {
    if (!('str' in it)) continue;
    const y = it.transform[5], x = it.transform[4], hgt = Math.abs(it.transform[3]) || lastH;
    if (lastY !== null && Math.abs(y - lastY) > Math.max(2, lastH * 0.5)) {
      lines.push(cur); if (lastY - y > lastH * 1.9) lines.push(''); cur = '';
    } else if (lastX !== null && cur && x - lastX > hgt * 0.6 && !/\s$/.test(cur) && it.str && !/^\s/.test(it.str)) cur += ' ';
    cur += it.str;
    lastY = y; lastX = x + (it.width || 0); lastH = hgt;
    if (it.hasEOL) { lines.push(cur); cur = ''; lastY = null; lastX = null; }
  }
  if (cur) lines.push(cur);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function makeTextView() {
  const area = h('textarea', { class: 'text-out', rows: 14, placeholder: '辨識結果會顯示在這裡，可以直接修改後再複製' });
  const meta = h('small', { class: 'muted' });
  const el = h('div', { class: 'panel hidden' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '文字內容'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(area.value); toast('已複製全部文字'); } catch { area.select(); toast('請按 Ctrl+C 複製', 'err'); } } }, '複製全部'))),
    meta, area);
  return { el, set(text, info) { area.value = text; meta.textContent = info || ''; el.classList.remove('hidden'); }, get value() { return area.value; } };
}

export function render(root, t) {
  const s = { mode: 'auto', langs: 'chi_tra+eng', out: 'txt', pageMark: true };
  root.append(toolHeader(t, { extra: '從 PDF 取出文字：一般 PDF 直接擷取；掃描或拍照做成的 PDF 會用本機 OCR 辨識。全部在你的裝置上處理，不會上傳。' }));

  const view = makeTextView();
  const settings = h('div', { class: 'panel' }, h('h3', {}, '設定'),
    h('div', { class: 'fields' },
      field('方式', select([['auto', '自動（有文字就擷取，掃描頁才 OCR）'], ['text', '只擷取文字（最快）'], ['ocr', '全部用 OCR 辨識']], s.mode, v => { s.mode = v; })),
      field('OCR 語言', select(OCR_LANGS, s.langs, v => { s.langs = v; })),
      field('輸出', select([['txt', '文字檔 TXT'], ['docx', 'Word（.docx）'], ['both', 'TXT＋Word']], s.out, v => { s.out = v; })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('標示頁碼（— 第 1 頁 —）', s.pageMark, v => { s.pageMark = v; }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, 'OCR 第一次使用會載入約 5–10 MB 的辨識引擎與語言資料（之後會快取）。辨識結果難免有錯字，重要文件請再核對。'));

  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '可一次多個 PDF', showThumbs: false,
    filter: f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
    process: async (file, ctx) => {
      const pdfjs = await getPdfjs();
      const task = pdfjs.getDocument({ ...PDF_DOC_OPTS, data: new Uint8Array(await file.arrayBuffer()) });
      ctx.signal.addEventListener('abort', () => { task.destroy(); stopOcr(); });
      const doc = await task.promise;
      const parts = []; let ocrPages = 0, confSum = 0;
      try {
        for (let p = 1; p <= doc.numPages; p++) {
          if (ctx.signal.aborted) throw new DOMException('取消', 'AbortError');
          const page = await doc.getPage(p);
          let text = '';
          if (s.mode !== 'ocr') text = textFromItems((await page.getTextContent()).items);
          const meaningful = text.replace(/\s/g, '').length;
          if (s.mode === 'ocr' || (s.mode === 'auto' && meaningful < 15)) {
            const base = page.getViewport({ scale: 1 }), scale = Math.min(3, 2600 / Math.max(base.width, base.height));
            const vp = page.getViewport({ scale });
            const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
            const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
            await page.render({ canvasContext: g, viewport: vp, canvas: c }).promise;
            ctx.note(`第 ${p} 頁 OCR 辨識中…`);
            const r = await recognize(prepCanvas(c, c.width, c.height), { langs: s.langs });
            c.width = c.height = 0;
            text = r.text; ocrPages++; confSum += r.conf || 0;
          }
          page.cleanup();
          parts.push((s.pageMark ? `— 第 ${p} 頁 —\n` : '') + text);
          ctx.progress(p / doc.numPages);
        }
      } finally { doc.destroy?.(); task.destroy(); }
      const all = parts.join('\n\n').trim();
      const info = `${file.name}：${doc.numPages} 頁` + (ocrPages ? `，其中 ${ocrPages} 頁使用 OCR（平均信心 ${Math.round(confSum / ocrPages)}%）` : '，全部直接擷取');
      view.set(all, info);
      ctx.note(ocrPages ? `OCR ${ocrPages} 頁` : '');
      if (!all.replace(/[\s—第頁0-9]/g, '')) ctx.note('沒有找到文字，可改選「全部用 OCR 辨識」');
      const outs = [];
      if (s.out !== 'docx') outs.push({ name: ctx.outName('txt'), blob: new Blob(['﻿' + all.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }) });
      if (s.out !== 'txt') outs.push({ name: ctx.outName('docx'), blob: await makeDocx(splitName(file.name)[0], all) });
      return outs;
    },
  });

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel' }, batch.el)));
  root.append(view.el);
}
