// 圖片文字辨識（OCR）：照片、截圖、掃描圖轉成文字，本機 Tesseract
import { h, toolHeader, field, select, checkbox, toast, saveAsFile } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, IMAGE_ACCEPT } from '../core/image.js';
import { makeDocx } from '../core/docx-lite.js';
import { recognize, prepCanvas, OCR_LANGS, stopOcr } from '../core/ocr.js';
import { makeTextView } from './pdf-text.js';

export function render(root, t) {
  const s = { langs: 'chi_tra+eng', out: 'txt', merge: true, psm: 3 };
  root.append(toolHeader(t, { extra: '把照片、截圖、掃描的講義或海報上的文字辨識出來，可複製或存成 Word。全部在你的裝置上處理，不會上傳。' }));
  const view = makeTextView();
  const settings = h('div', { class: 'panel' }, h('h3', {}, '設定'),
    h('div', { class: 'fields' },
      field('語言', select(OCR_LANGS, s.langs, v => { s.langs = v; })),
      field('版面', select([[3, '自動判斷（一般文件）'], [6, '單一區塊（截圖、一段文字）'], [11, '零散文字（海報、標語）']], s.psm, v => { s.psm = +v; })),
      field('輸出', select([['txt', '文字檔 TXT'], ['docx', 'Word（.docx）'], ['none', '只顯示，不存檔']], s.out, v => { s.out = v; })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('多張圖片合併成一份', s.merge, v => { s.merge = v; }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '提示：拍照時盡量正對、光線均勻；只框需要的範圍（可先用「圖片裁切」）辨識會更準。電腦上也可以直接 Ctrl＋V 貼上截圖。'));

  const results = [];

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '照片、截圖、掃描圖（JPG、PNG、HEIC…），可一次多張', defaultPattern: '{name}_文字',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    onChange: () => { results.length = 0; },
    process: async (file, ctx) => {
      if (ctx.index === 0) results.length = 0;
      const onAbort = () => stopOcr(); ctx.signal.addEventListener('abort', onAbort);
      try {
        const im = await decodeImage(file);
        const c = prepCanvas(im.source, im.width, im.height);
        im.close();
        ctx.progress(0.15);
        const r = await recognize(c, { langs: s.langs, psm: s.psm });
        c.width = c.height = 0;
        results[ctx.index] = { name: file.name, text: r.text, conf: r.conf || 0 };
        const done = results.filter(Boolean);
        view.set(done.map(x => (done.length > 1 ? `— ${x.name} —\n` : '') + x.text).join('\n\n'), done.map(x => `${x.name}（信心 ${Math.round(x.conf)}%）`).join('、'));
        if (!r.text) ctx.note('沒有辨識到文字');
        if (s.out === 'none' || (s.merge && batch.getFiles().length > 1)) return [];
        if (s.out === 'txt') return [{ name: ctx.outName('txt'), blob: new Blob(['﻿' + r.text.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }) }];
        return [{ name: ctx.outName('docx'), blob: await makeDocx('', r.text) }];
      } finally { ctx.signal.removeEventListener('abort', onAbort); }
    },
  });

  const mergeBtn = h('button', { class: 'btn', onclick: async () => {
    const done = results.filter(Boolean); if (!done.length) { toast('請先辨識圖片'); return; }
    const all = done.map(x => (done.length > 1 ? `— ${x.name} —\n` : '') + x.text).join('\n\n');
    if (s.out === 'docx') await saveAsFile(() => makeDocx('', all), '文字辨識.docx');
    else await saveAsFile(new Blob(['﻿' + all.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), '文字辨識.txt');
  } }, '儲存合併的文字…');
  view.el.append(h('div', { class: 'actions' }, mergeBtn));

  // 貼上截圖
  const onPaste = e => {
    if (!root.isConnected) { window.removeEventListener('paste', onPaste); return; }
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); batch.addFiles(files.map((f, i) => new File([f], `貼上的圖片${i + 1}.png`, { type: f.type }))); }
  };
  window.addEventListener('paste', onPaste);

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel' }, batch.el)));
  root.append(view.el);
}
