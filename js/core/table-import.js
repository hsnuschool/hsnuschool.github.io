// 本機讀取 CSV 與 Excel（.xlsx）表格，不上傳
import { getJSZip } from './loader.js';

export function decodeText(buf) {
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return new TextDecoder('utf-8').decode(bytes.slice(3));
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.slice(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('big5').decode(bytes); } // 台灣 Windows Excel 預設另存的 CSV 多為 Big5
}

export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const delim = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

function colIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export async function parseXLSX(buf) { return (await parseXLSXAll(buf, true))[0]?.rows || []; }

// 讀取活頁簿中所有工作表：回傳 [{ name, rows }]
export async function parseXLSXAll(buf, firstOnly = false) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(buf);
  const P = new DOMParser();
  const xml = async p => { const f = zip.file(p); return f ? P.parseFromString(await f.async('string'), 'application/xml') : null; };
  const wb = await xml('xl/workbook.xml');
  if (!wb) throw new Error('不是有效的 Excel（.xlsx）檔案');
  const rels = await xml('xl/_rels/workbook.xml.rels');
  const relMap = {};
  for (const r of rels.getElementsByTagName('Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target');
  const shared = [];
  const ss = await xml('xl/sharedStrings.xml');
  if (ss) for (const si of ss.getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map(t => t.textContent).join(''));
  const out = [];
  for (const sh of wb.getElementsByTagName('sheet')) {
    const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = relMap[rid] || 'worksheets/sheet1.xml';
    const sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const sheet = await xml(sheetPath);
    if (!sheet) continue;
    const rows = [];
    for (const r of sheet.getElementsByTagName('row')) {
      const ri = parseInt(r.getAttribute('r') || rows.length + 1) - 1;
      const row = [];
      for (const c of r.getElementsByTagName('c')) {
        const ci = colIndex(c.getAttribute('r') || 'A1');
        const type = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0];
        let val = '';
        if (type === 's') val = shared[parseInt(v?.textContent)] ?? '';
        else if (type === 'inlineStr') val = [...c.getElementsByTagName('t')].map(t => t.textContent).join('');
        else if (type === 'b') val = v && v.textContent === '1' ? 'TRUE' : 'FALSE';
        else if (type === 'str' || type === 'e') val = v ? v.textContent : '';
        else { // 數字：去除 Excel 浮點儲存誤差（74.90000000000001 → 74.9）
          val = v ? v.textContent : '';
          if (/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(val)) val = String(Number(parseFloat(val).toPrecision(15)));
        }
        row[ci] = val;
      }
      rows[ri] = Array.from(row, x => x ?? '');
    }
    out.push({ name: sh.getAttribute('name') || `工作表${out.length + 1}`, rows: Array.from(rows, x => x ?? []).filter(r => r.some(c => String(c).trim() !== '')) });
    if (firstOnly) break;
  }
  return out;
}

export async function readTableFile(file) {
  const buf = await file.arrayBuffer();
  if (/\.xlsx$/i.test(file.name)) return parseXLSX(buf);
  if (/\.xls$/i.test(file.name)) throw new Error('舊版 .xls 請先用 Excel 另存為 .xlsx 或 CSV');
  return parseCSV(decodeText(buf));
}
