// 名單表格：從 Excel 複製貼上、匯入 Excel／CSV、下載範本、直接在表格中編修
import { h, toast, saveAsFile } from './ui.js';
import { parseCSV, readTableFile } from './table-import.js';
import { makeXlsx } from './xlsx-write.js';

const norm = s => String(s ?? '').replace(/[\s　（）()：:／/、_\-]/g, '').toLowerCase();

// columns: [{ key, label, aliases?: [], multiline?, width?, placeholder? }]
export function createDataTable({ columns, sample = [], templateName = '名單範本', onChange, maxRows = 2000, hint = '' }) {
  let rows = [];
  const changed = () => { count.textContent = rows.length ? `共 ${rows.length} 筆` : '尚未加入資料'; onChange && onChange(rows); };

  // 依標題列對應欄位；找不到標題就依欄位順序
  function mapRows(table) {
    if (!table.length) return [];
    const head = table[0].map(norm);
    const idx = columns.map(c => head.findIndex(x => x && [c.label, c.key, ...(c.aliases || [])].map(norm).some(a => a && (x === a || x.includes(a) || a.includes(x)))));
    const hasHeader = idx.filter(i => i >= 0).length >= Math.min(2, columns.length);
    const body = hasHeader ? table.slice(1) : table;
    const map = hasHeader ? idx : columns.map((_, i) => i);
    return body.map(r => Object.fromEntries(columns.map((c, ci) => [c.key, map[ci] >= 0 ? String(r[map[ci]] ?? '').trim() : '']))).filter(o => Object.values(o).some(v => v));
  }
  function setRows(list, mode = 'replace') {
    rows = (mode === 'append' ? rows.concat(list) : list).slice(0, maxRows);
    renderTable(); changed();
  }

  const tbody = h('tbody');
  function renderTable() {
    tbody.innerHTML = '';
    rows.forEach((r, ri) => {
      tbody.append(h('tr', {},
        h('td', { class: 'dt-n' }, ri + 1),
        columns.map(c => h('td', {}, c.options
          ? (() => { const sel = h('select', { onchange: e => { r[c.key] = e.target.value; changed(); } }, c.options.map(o => h('option', { value: o }, o || '（預設）'))); sel.value = c.options.includes(r[c.key]) ? r[c.key] : ''; return sel; })()
          : c.multiline
          ? h('textarea', { rows: 2, value: r[c.key] || '', placeholder: c.placeholder || '', oninput: e => { r[c.key] = e.target.value; changed(); } }, r[c.key] || '')
          : h('input', { type: 'text', value: r[c.key] || '', placeholder: c.placeholder || '', oninput: e => { r[c.key] = e.target.value; changed(); } }))),
        h('td', {}, h('button', { class: 'btn small dt-del', title: '刪除這一列', onclick: () => { rows.splice(ri, 1); renderTable(); changed(); } }, '✕'))));
    });
    if (!rows.length) tbody.append(h('tr', {}, h('td', { colspan: columns.length + 2, class: 'muted', style: { textAlign: 'center', padding: '18px' } }, '還沒有資料：可以匯入 Excel、從 Excel 複製後貼上，或按「新增一列」手動輸入')));
  }

  const pasteBox = h('textarea', { class: 'dt-paste', rows: 4, placeholder: `在 Excel 選取資料（可含標題列）→ 複製 → 在這裡貼上\n欄位：${columns.map(c => c.label).join('、')}` });
  pasteBox.addEventListener('paste', () => setTimeout(() => {
    const list = mapRows(parseCSV(pasteBox.value.replace(/\r/g, '')));
    if (list.length) { setRows(list, rows.length ? 'append' : 'replace'); pasteBox.value = ''; toast(`已加入 ${list.length} 筆`); }
  }, 0));
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const list = mapRows(await readTableFile(f)); if (!list.length) throw new Error('檔案中沒有資料'); setRows(list); toast(`已匯入 ${list.length} 筆`); }
    catch (err) { toast('匯入失敗：' + err.message, 'err'); }
  } });
  const count = h('span', { class: 'muted', style: { fontSize: '.88rem' } });

  const el = h('div', { class: 'dt' },
    hint ? h('p', { class: 'muted', style: { fontSize: '.85rem', marginTop: 0 } }, hint) : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary small', onclick: () => file.click() }, '匯入 Excel／CSV'),
      h('button', { class: 'btn small', onclick: () => saveAsFile(() => makeXlsx([{ name: '名單', rows: [columns.map(c => c.label), ...sample.map(s => columns.map(c => s[c.key] ?? ''))] }]), templateName + '.xlsx') }, '下載 Excel 範本'),
      h('button', { class: 'btn small', onclick: () => { rows.push(Object.fromEntries(columns.map(c => [c.key, '']))); renderTable(); changed(); const last = tbody.querySelector('tr:last-child input, tr:last-child textarea'); last && last.focus(); } }, '＋ 新增一列'),
      sample.length ? h('button', { class: 'btn small', onclick: () => setRows(sample.map(s => ({ ...s }))) }, '填入範例') : null,
      h('button', { class: 'btn small', onclick: () => { if (rows.length) setRows([]); } }, '清空'),
      count, file),
    pasteBox,
    h('div', { class: 'dt-wrap' }, h('table', { class: 'dt-table' },
      h('thead', {}, h('tr', {}, h('th', {}, '#'), columns.map(c => h('th', { style: c.width ? { minWidth: c.width } : {} }, c.label)), h('th', {}, ''))), tbody)));
  renderTable(); changed();
  return { el, get rows() { return rows; }, setRows };
}
