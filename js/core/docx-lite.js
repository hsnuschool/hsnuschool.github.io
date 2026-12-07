// 在瀏覽器內產生最精簡、可用 Word 開啟的 .docx
import { getJSZip } from './loader.js';

const x = s => String(s).replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export async function makeDocx(title, text) {
  const JSZip = await getJSZip();
  const zip = new JSZip();
  const run = (t, bold, size) => `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微軟正黑體"/>${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:eastAsia="zh-TW"/></w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (t, bold = false, size = 24) => `<w:p><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr>${t ? run(t, bold, size) : ''}</w:p>`;
  const body = (title ? para(title, true, 32) : '') + String(text).replace(/\r/g, '').split('\n').map(l => para(l)).join('');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

// 以瀏覽器列印另存 PDF（可正確顯示中文，不需內嵌大型字型檔）
export function printAsPdf(title, text) {
  const w = window.open('', '_blank');
  if (!w) throw new Error('瀏覽器阻擋了新視窗，請允許彈出視窗後再試');
  const esc = s => String(s).replace(/[<>&]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[m]));
  w.document.write(`<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12pt/1.8 "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;margin:2cm;color:#111}h1{font-size:16pt}p{margin:0 0 .8em;white-space:pre-wrap}.tip{background:#fef3c7;padding:8px 12px;border-radius:8px;font-size:10pt}@media print{.tip{display:none}}</style></head><body><p class="tip">請在列印視窗選擇「另存為 PDF」。</p><h1>${esc(title)}</h1>${String(text).split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join('')}<script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}
