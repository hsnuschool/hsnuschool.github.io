import { h, toolHeader, field, segmented, numberInput } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { getPDFLib } from '../core/loader.js';
import { loadPdf } from './pdf-merge.js';

// 解析「1-3, 5, 8-」這類頁碼範圍；回傳每組 0 起算的頁碼陣列
export function parseRanges(str, total) {
  const groups = [];
  for (const part of String(str).replace(/[，、；;]/g, ',').split(',')) {
    const p = part.trim().replace(/[～~－—–]/g, '-');
    if (!p) continue;
    const m = p.match(/^(\d*)\s*-\s*(\d*)$/);
    let a, b;
    if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : total; }
    else if (/^\d+$/.test(p)) { a = b = +p; }
    else throw new Error(`看不懂頁碼「${part.trim()}」，請用 1-3, 5 這樣的格式`);
    if (a < 1 || b > total || a > b) throw new Error(`頁碼「${part.trim()}」超出範圍（本檔共 ${total} 頁）`);
    const g = [];
    for (let i = a; i <= b; i++) g.push(i - 1);
    groups.push(g);
  }
  if (!groups.length) throw new Error('請輸入頁碼');
  return groups;
}

export function render(root, t) {
  const s = { mode: 'each', ranges: '1-3, 4-', every: 2, pages: '1, 3-5' };
  root.append(toolHeader(t, { extra: '拆分 PDF、擷取需要的頁面，或刪除不要的頁面。原本的文字與向量內容不會改變。' }));
  const rangeIn = h('input', { type: 'text', value: s.ranges, oninput: e => { s.ranges = e.target.value; } });
  const pagesIn = h('input', { type: 'text', value: s.pages, oninput: e => { s.pages = e.target.value; } });
  const boxes = {
    each: h('p', { class: 'muted' }, '每一頁輸出成一個 PDF，最後可打包成 ZIP。'),
    ranges: field('頁碼範圍（每個範圍輸出一個檔案）', rangeIn, { hint: '例如「1-3, 4-6, 7-」：1–3 頁一份、4–6 頁一份、第 7 頁到最後一份', wide: true }),
    every: field('每幾頁拆成一份', numberInput(s.every, { min: 1 }, v => { s.every = Math.max(1, v | 0); })),
    extract: field('要擷取的頁碼（合成一份）', pagesIn, { hint: '例如「1, 3-5, 10」', wide: true }),
    delete: field('要刪除的頁碼', pagesIn.cloneNode(), { hint: '例如「2, 7-8」，其餘頁面保留', wide: true }),
  };
  boxes.delete.querySelector('input').addEventListener('input', e => { s.pages = e.target.value; });
  const area = h('div', { class: 'fields', style: { marginTop: '14px' } });
  const show = m => { area.innerHTML = ''; area.append(boxes[m]); };
  root.append(h('div', { class: 'panel' }, h('h3', {}, '處理方式'),
    segmented([['each', '每頁一檔'], ['ranges', '依範圍分割'], ['every', '每 N 頁'], ['extract', '擷取頁面'], ['delete', '刪除頁面']], s.mode, v => { s.mode = v; show(v); }), area));
  show(s.mode);

  const batch = createBatch({
    accept: 'application/pdf,.pdf', hint: '可一次處理多份 PDF，套用相同設定', defaultPattern: '{name}{n}', zipName: 'PDF分割.zip', showSaving: false,
    filter: f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
    process: async (file, ctx) => {
      const PDFLib = await getPDFLib();
      const src = await loadPdf(PDFLib, file);
      const total = src.getPageCount();
      let groups, suffixes;
      if (s.mode === 'each') groups = [...Array(total).keys()].map(i => [i]);
      else if (s.mode === 'every') { groups = []; for (let i = 0; i < total; i += s.every) groups.push([...Array(Math.min(s.every, total - i)).keys()].map(k => i + k)); }
      else if (s.mode === 'ranges') groups = parseRanges(s.ranges, total);
      else if (s.mode === 'extract') groups = [parseRanges(s.pages, total).flat()];
      else {
        const del = new Set(parseRanges(s.pages, total).flat());
        const keep = [...Array(total).keys()].filter(i => !del.has(i));
        if (!keep.length) throw new Error('不能刪除全部頁面');
        groups = [keep];
      }
      const digits = String(total).length;
      const outs = [];
      for (let gi = 0; gi < groups.length; gi++) {
        if (ctx.signal.aborted) throw new DOMException('取消', 'AbortError');
        const g = groups[gi];
        const doc = await PDFLib.PDFDocument.create();
        (await doc.copyPages(src, g)).forEach(p => doc.addPage(p));
        const bytes = await doc.save({ useObjectStreams: true });
        let suffix;
        if (s.mode === 'extract') suffix = '_擷取';
        else if (s.mode === 'delete') suffix = '_刪頁後';
        else suffix = g.length === 1 ? `_p${String(g[0] + 1).padStart(digits, '0')}` : `_p${String(g[0] + 1).padStart(digits, '0')}-${String(g[g.length - 1] + 1).padStart(digits, '0')}`;
        outs.push({ name: ctx.outName('pdf', suffix), blob: new Blob([bytes], { type: 'application/pdf' }) });
        ctx.progress((gi + 1) / groups.length);
      }
      ctx.note(`原檔 ${total} 頁 → 產生 ${outs.length} 個檔案`);
      return outs;
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
