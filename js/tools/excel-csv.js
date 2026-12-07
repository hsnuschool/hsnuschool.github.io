// Excel／CSV 轉檔、編碼修正、貼上文字轉表格、資料整理
import { h, toolHeader, field, segmented, select, checkbox, toast, saveAsFile } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { parseXLSXAll, parseCSV, decodeText } from '../core/table-import.js';
import { makeXlsx, toCSV } from '../core/xlsx-write.js';

const FW = /[！-～]/g;
export function cleanRows(rows, o) {
  let out = rows.map(r => r.map(v => {
    let s = String(v ?? '');
    if (o.trim) s = s.replace(/[ 　]/g, ' ').replace(/\s+/g, ' ').trim();
    if (o.halfwidth) s = s.replace(FW, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    return s;
  }));
  if (o.dropEmpty) out = out.filter(r => r.some(c => c !== ''));
  if (o.dedupe) { const seen = new Set(); out = out.filter(r => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; }); }
  return out;
}
// 貼上的文字：自動判斷 Tab（從 Excel／網頁複製）、逗號，或連續空白
export function textToRows(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
  if (!lines.length) return [];
  const tabs = lines.filter(l => l.includes('\t')).length, commas = lines.filter(l => l.includes(',')).length;
  if (tabs >= lines.length / 2) return lines.map(l => l.split('\t'));
  if (commas >= lines.length / 2) return parseCSV(lines.join('\n'));
  return lines.map(l => l.trim().split(/\s{2,}|\s*[|｜]\s*|\s+/));
}

export function render(root, t) {
  const o = { to: 'xlsx', trim: true, dropEmpty: true, dedupe: false, halfwidth: false, allSheets: true };
  root.append(toolHeader(t, { extra: 'Excel 與 CSV 互轉、修正 CSV 中文亂碼，也能把貼上的文字整理成表格。資料只在本機處理。' }));

  const opts = h('div', { class: 'row' },
    checkbox('去除多餘空白', o.trim, v => { o.trim = v; }),
    checkbox('刪除空白列', o.dropEmpty, v => { o.dropEmpty = v; }),
    checkbox('刪除重複列', o.dedupe, v => { o.dedupe = v; }),
    checkbox('全形英數轉半形', o.halfwidth, v => { o.halfwidth = v; }));

  const batch = createBatch({
    accept: '.xlsx,.csv,.txt,.tsv', hint: '支援 .xlsx、.csv、.tsv；舊版 .xls 請先另存為 .xlsx', zipName: '表格轉檔.zip', showSaving: false,
    filter: f => /\.(xlsx|csv|txt|tsv)$/i.test(f.name),
    process: async (file, ctx) => {
      const buf = await file.arrayBuffer();
      let sheets;
      if (/\.xlsx$/i.test(file.name)) sheets = await parseXLSXAll(buf, !o.allSheets);
      else { const text = decodeText(buf); sheets = [{ name: '工作表1', rows: /\.tsv$/i.test(file.name) ? text.split(/\r?\n/).filter(Boolean).map(l => l.split('\t')) : parseCSV(text) }]; }
      sheets = sheets.map(s => ({ ...s, rows: cleanRows(s.rows, o) }));
      const nRows = sheets.reduce((a, s) => a + s.rows.length, 0);
      ctx.note(`${sheets.length} 個工作表，共 ${nRows} 列`);
      if (o.to === 'xlsx') return [{ name: ctx.outName('xlsx'), blob: await makeXlsx(sheets, { headerBold: true }) }];
      return sheets.map(s => ({ name: ctx.outName('csv', sheets.length > 1 ? '_' + s.name : ''), blob: new Blob(['﻿' + toCSV(s.rows)], { type: 'text/csv;charset=utf-8' }) }));
    },
  });

  // 貼上文字轉表格
  const pasteTa = h('textarea', { rows: 7, placeholder: '從網頁、Word、LINE 或 Excel 複製表格內容貼在這裡…' });
  const preview = h('div', { style: { overflowX: 'auto', marginTop: '10px' } });
  let pasted = [];
  const doPreview = () => {
    pasted = cleanRows(textToRows(pasteTa.value), o);
    preview.innerHTML = '';
    if (!pasted.length) return;
    const tbl = h('table', { class: 'simple' });
    pasted.slice(0, 12).forEach((r, i) => tbl.append(h('tr', {}, r.map(c => h(i === 0 ? 'th' : 'td', {}, c)))));
    preview.append(tbl, h('p', { class: 'muted', style: { fontSize: '.82rem' } }, `共 ${pasted.length} 列 × ${Math.max(...pasted.map(r => r.length))} 欄${pasted.length > 12 ? '，只顯示前 12 列' : ''}`));
  };
  pasteTa.addEventListener('input', doPreview);

  root.append(
    h('div', { class: 'panel' },
      h('h3', {}, '檔案轉換'),
      h('div', { class: 'fields' },
        h('div', { class: 'field' }, h('span', {}, '轉換成'), segmented([['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV（UTF-8）']], o.to, v => { o.to = v; })),
        h('div', { class: 'field' }, h('span', {}, 'Excel 多個工作表'), checkbox('全部轉換（CSV 會各存一檔）', o.allSheets, v => { o.allSheets = v; }))),
      h('div', { style: { margin: '10px 0 14px' } }, h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '資料整理：'), opts),
      h('div', { class: 'note' }, '中文亂碼：台灣 Windows Excel 存的 CSV 多為 Big5 編碼，本工具會自動辨識；輸出的 CSV 為含 BOM 的 UTF-8，用 Excel、Google 試算表、Numbers 開啟都不會亂碼。'),
      batch.el),
    h('div', { class: 'panel' },
      h('h3', {}, '貼上文字轉成表格'),
      pasteTa, preview,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: async () => { doPreview(); if (!pasted.length) return toast('請先貼上內容', 'err'); await saveAsFile(() => makeXlsx([{ name: '工作表1', rows: pasted }]), '表格.xlsx'); } }, '儲存 Excel…'),
        h('button', { class: 'btn', onclick: () => { doPreview(); if (!pasted.length) return toast('請先貼上內容', 'err'); saveAsFile(new Blob(['﻿' + toCSV(pasted)], { type: 'text/csv' }), '表格.csv'); } }, '儲存 CSV…'),
        h('button', { class: 'btn', onclick: async () => { doPreview(); if (!pasted.length) return; try { await navigator.clipboard.writeText(pasted.map(r => r.join('\t')).join('\n')); toast('已複製，可直接貼到 Excel 或 Google 試算表'); } catch { toast('無法複製', 'err'); } } }, '複製（可貼到 Excel）'))));
}
