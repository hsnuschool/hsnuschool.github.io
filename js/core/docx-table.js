// 表格型 Word（簽到表、名條）：每頁一個標題＋一個固定列高的表格，全部是可編輯文字
import { getJSZip } from './loader.js';

const x = s => String(s ?? '').replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const tw = v => Math.round(v * 56.6929);
const FONT_NAME = { kai: '標楷體', serif: '新細明體', sans: '微軟正黑體' };

// pages: [{ title, lines: [[左, 右], ...], corner, cols: [{ wMm, head, sub, align }], rows: [[{ t, mark, bold, color }]], rowHMm, headHMm }]
export async function makeTableDocx(pages, { wMm, hMm, mMm = 10, font = 'sans' }) {
  const JSZip = await getJSZip(), zip = new JSZip(), fn = FONT_NAME[font] || FONT_NAME.sans;
  const rPr = (pt, o = {}) => `<w:rPr><w:rFonts w:ascii="${fn}" w:eastAsia="${fn}" w:hAnsi="${fn}"/>${o.bold ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color.replace('#', '')}"/>` : ''}${o.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>` : ''}<w:sz w:val="${Math.round(pt * 2)}"/><w:szCs w:val="${Math.round(pt * 2)}"/><w:lang w:eastAsia="zh-TW"/></w:rPr>`;
  const run = (t, pt, o) => `<w:r>${rPr(pt, o)}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const pPr = (jc, after = 0, tabs = '') => `<w:pPr>${tabs}<w:spacing w:before="0" w:after="${after}" w:line="240" w:lineRule="auto"/><w:jc w:val="${jc}"/></w:pPr>`;
  const textW = wMm - mMm * 2;
  // 依字數縮小字級，避免換行（全形字約 1 個字級寬，半形約 0.55）
  const fitPt = (t, wM, max) => { const units = [...String(t)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 1 : 0.55), 0); return Math.max(6, Math.min(max, Math.floor(((wM - 4) * 0.92 / 0.3528 / Math.max(1, units)) * 2) / 2)); };
  const pageXml = (p, last) => {
    let out = `<w:p>${pPr('center', p.subtitle ? 20 : 60)}${run(p.title, 16, { bold: true })}</w:p>`;
    if (p.subtitle) out += `<w:p>${pPr('center', 60)}${run(p.subtitle, 14, { bold: true })}</w:p>`;
    const tabs = `<w:tabs><w:tab w:val="left" w:pos="${tw(textW / 2)}"/><w:tab w:val="right" w:pos="${tw(textW)}"/></w:tabs>`;
    (p.lines || []).forEach((ln, i) => {
      const parts = ln.filter(v => v != null);
      out += `<w:p>${pPr('left', i === p.lines.length - 1 ? 100 : 20, tabs)}${parts.map((t, k) => (k ? '<w:r><w:tab/></w:r>' : '') + run(t, 10.5)).join('')}${i === 0 && p.corner ? `<w:r><w:tab/></w:r>${parts.length < 2 ? '<w:r><w:tab/></w:r>' : ''}${run(p.corner, 9, { color: '555555' })}` : ''}</w:p>`;
    });
    if (!(p.lines || []).length && p.corner) out += `<w:p>${pPr('right', 100)}${run(p.corner, 9, { color: '555555' })}</w:p>`;
    const grid = p.cols.map(c => `<w:gridCol w:w="${tw(c.wMm)}"/>`).join('');
    const border = '<w:tblBorders><w:top w:val="single" w:sz="8" w:color="222222"/><w:left w:val="single" w:sz="8" w:color="222222"/><w:bottom w:val="single" w:sz="8" w:color="222222"/><w:right w:val="single" w:sz="8" w:color="222222"/><w:insideH w:val="single" w:sz="4" w:color="555555"/><w:insideV w:val="single" w:sz="4" w:color="555555"/></w:tblBorders>';
    const cell = (c, inner, fill) => `<w:tc><w:tcPr><w:tcW w:w="${tw(c.wMm)}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:vAlign w:val="${inner.top ? 'top' : 'center'}"/></w:tcPr>${inner.xml}</w:tc>`;
    const head = `<w:tr><w:trPr><w:trHeight w:val="${tw(p.headHMm)}" w:hRule="exact"/><w:tblHeader/></w:trPr>${p.cols.map(c => cell(c, { xml: `<w:p>${pPr('center')}${run(c.head, 9.5, { bold: true })}${c.sub ? '<w:r><w:br/></w:r>' + run(c.sub, 8, { color: '555555' }) : ''}</w:p>` }, 'EEF2F6')).join('')}</w:tr>`;
    const body = p.rows.map((r, ri) => `<w:tr><w:trPr><w:trHeight w:val="${tw(p.rowHs ? p.rowHs[ri] : p.rowHMm)}" w:hRule="${p.rowHs ? 'atLeast' : 'exact'}"/><w:cantSplit/></w:trPr>${p.cols.map((c, ci) => {
      const v = r[ci] || {};
      if (v.mark) return cell(c, { top: true, xml: `<w:p>${pPr('left')}${run(v.mark, 7, { bold: true, color: '8A5A00', shade: 'FFF3CD' })}</w:p>` }, ri % 2 && !p.plain ? 'F6F8FA' : null);
      return cell(c, { xml: `<w:p>${pPr(c.align === 'left' ? 'left' : 'center')}${v.t ? run(v.t, v.wrap ? 11 : fitPt(v.t, c.wMm, v.small ? 8.5 : 11), { bold: v.bold, color: v.color }) : ''}</w:p>` }, ri % 2 && !p.plain ? 'F6F8FA' : null);
    }).join('')}</w:tr>`).join('');
    out += `<w:tbl><w:tblPr><w:tblW w:w="${tw(p.cols.reduce((a, c) => a + c.wMm, 0))}" w:type="dxa"/><w:tblLayout w:type="fixed"/>${border}<w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${p.noHead ? '' : head}${body}</w:tbl>`;
    if (!last) out += '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
    else out += '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
    return out;
  };
  const sect = `<w:sectPr><w:pgSz w:w="${tw(wMm)}" w:h="${tw(hMm)}"${wMm > hMm ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(mMm)}" w:right="${tw(mMm)}" w:bottom="${tw(mMm * 0.5)}" w:left="${tw(mMm)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
  const body = pages.map((p, i) => pageXml(p, i === pages.length - 1)).join('');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${sect}</w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
