import { h, toolHeader, field, select, numberInput, sanitizeName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPDFLib } from '../core/loader.js';
import { decodeImage, drawToCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { readExif } from './exif-strip.js';

const PAGE = { a4: [595.28, 841.89], a3: [841.89, 1190.55], letter: [612, 792], b5: [498.9, 708.66] };
const MM = 72 / 25.4;

export function render(root, t) {
  const s = { page: 'a4', orient: 'auto', margin: 10, fit: 'contain', quality: 'standard', name: '圖片合併' };
  root.append(toolHeader(t, { extra: '把多張照片、掃描檔或作品依順序合併成一份 PDF，適合學習歷程、作品集與作業繳交。' }));
  root.append(h('div', { class: 'panel' }, h('h3', {}, 'PDF 設定'),
    h('div', { class: 'fields' },
      field('檔名', h('input', { type: 'text', value: s.name, oninput: e => { s.name = e.target.value; } })),
      field('紙張大小', select([['a4', 'A4'], ['a3', 'A3'], ['b5', 'B5'], ['letter', 'Letter'], ['image', '依照片原尺寸（無白邊）']], s.page, v => { s.page = v; })),
      field('方向', select([['auto', '自動（依照片橫直）'], ['portrait', '直式'], ['landscape', '橫式']], s.orient, v => { s.orient = v; })),
      field('邊界（mm）', numberInput(s.margin, { min: 0, max: 50 }, v => { s.margin = Math.max(0, v || 0); })),
      field('圖片擺放', select([['contain', '完整顯示'], ['cover', '填滿頁面（可能裁切）']], s.fit, v => { s.fit = v; })),
      field('圖片畫質', select([['original', '原始畫質（檔案較大）'], ['high', '高畫質（長邊 3000 px）'], ['standard', '標準（長邊 2000 px）'], ['small', '縮小（長邊 1400 px）']], s.quality, v => { s.quality = v; })))));

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '選擇多張圖片，依清單由上到下排列成頁面', sortable: true, naming: false, startLabel: '產生 PDF',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    combine: async (files, ctx) => {
      const PDFLib = await getPDFLib();
      const pdf = await PDFLib.PDFDocument.create();
      const maxSide = { original: 0, high: 3000, standard: 2000, small: 1400 }[s.quality];
      const q = { original: 0.95, high: 0.88, standard: 0.82, small: 0.75 }[s.quality];
      for (let i = 0; i < files.length; i++) {
        if (ctx.isCancelled()) throw new DOMException('取消', 'AbortError');
        const f = files[i];
        let embedded;
        const bytes = new Uint8Array(await f.arrayBuffer());
        const isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8, isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
        if (s.quality === 'original' && isJpg && readExif(bytes).orientation === 1) embedded = await pdf.embedJpg(bytes);
        else if (s.quality === 'original' && isPng) embedded = await pdf.embedPng(bytes);
        else {
          const img = await decodeImage(f);
          let w = img.width, hh = img.height;
          if (maxSide && Math.max(w, hh) > maxSide) { const k = maxSide / Math.max(w, hh); w *= k; hh *= k; }
          const c = drawToCanvas(img, w, hh, { background: '#ffffff' });
          img.close();
          const blob = await canvasToBlob(c, 'image/jpeg', q);
          releaseCanvas(c);
          embedded = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        }
        const iw = embedded.width, ih = embedded.height;
        let pw, ph;
        if (s.page === 'image') { pw = iw * 0.75; ph = ih * 0.75; }
        else {
          [pw, ph] = PAGE[s.page];
          const land = s.orient === 'landscape' || (s.orient === 'auto' && iw > ih);
          if (land) [pw, ph] = [ph, pw];
        }
        const page = pdf.addPage([pw, ph]);
        const m = s.page === 'image' ? 0 : s.margin * MM;
        const bw = pw - 2 * m, bh = ph - 2 * m;
        const sc = s.fit === 'cover' && s.page !== 'image' ? Math.max(bw / iw, bh / ih) : Math.min(bw / iw, bh / ih);
        const dw = iw * sc, dh = ih * sc;
        page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
        ctx.itemProgress(i, 1);
        ctx.progress((i + 1) / (files.length + 1));
      }
      const out = await pdf.save({ useObjectStreams: true });
      return [{ name: sanitizeName(s.name || '圖片合併') + '.pdf', blob: new Blob([out], { type: 'application/pdf' }) }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
