// 獎狀套印用 Word：每人一頁，文字放在「固定位置」的無框表格中（可在 Word 直接修改、拖曳），可附對位底圖
import { getJSZip } from './loader.js';

const x = s => String(s).replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const tw = mmv => Math.round(mmv * 56.6929);           // mm → twips
const emu = mmv => Math.round(mmv * 36000);             // mm → EMU
const FONT_NAME = { kai: '標楷體', serif: '新細明體', sans: '微軟正黑體' };
const NONE = '<w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/>';

// pages: [{ items: [{ text, x, y, w, h, vertical, align, size, font, bold, color, lh, spacing }] }]，座標皆為 mm（左上角）
export async function makeCertDocx(pages, { wMm, hMm, bg = null }) {
  const JSZip = await getJSZip(), zip = new JSZip();
  const landscape = wMm > hMm;
  const sect = `<w:sectPr><w:pgSz w:w="${tw(wMm)}" w:h="${tw(hMm)}"${landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="284" w:right="284" w:bottom="284" w:left="284" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
  const spacer = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>';
  const bgXml = bg ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${emu(wMm)}" cy="${emu(hMm)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="ID" name="對位底圖（列印前可刪除）"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="ID" name="bg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdBg"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(wMm)}" cy="${emu(hMm)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>` : '';
  let pid = 1;
  const item = it => {
    const W = Math.max(5, it.wMmBox), H = Math.max(5, it.hMmBox);
    const left = it.leftMm, top = it.y;
    const fn = FONT_NAME[it.font] || FONT_NAME.kai, col = (it.color || '#000000').replace('#', '');
    const rpr = `<w:rPr><w:rFonts w:ascii="${fn}" w:eastAsia="${fn}" w:hAnsi="${fn}" w:cs="${fn}"/>${it.bold ? '<w:b/><w:bCs/>' : ''}<w:color w:val="${col}"/>${it.spacing ? `<w:spacing w:val="${Math.round(it.spacing * it.size * 20)}"/>` : ''}<w:sz w:val="${Math.round(it.size * 2)}"/><w:szCs w:val="${Math.round(it.size * 2)}"/><w:lang w:eastAsia="zh-TW"/></w:rPr>`;
    const jc = it.vertical ? 'left' : ({ center: 'center', left: 'left', right: 'right' }[it.align] || 'center');
    const paras = String(it.text).split('\n').map(line => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.round((it.lh || 1.5) * 240)}" w:lineRule="auto"/><w:jc w:val="${jc}"/>${rpr}</w:pPr>${line ? `<w:r>${rpr}<w:t xml:space="preserve">${x(line)}</w:t></w:r>` : ''}</w:p>`).join('');
    return `<w:tbl><w:tblPr><w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="0" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="${tw(left)}" w:tblpY="${tw(top)}"/><w:tblOverlap w:val="overlap"/><w:tblW w:w="${tw(W)}" w:type="dxa"/><w:tblBorders>${NONE}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid><w:gridCol w:w="${tw(W)}"/></w:tblGrid><w:tr>${it.vertical ? `<w:trPr><w:trHeight w:val="${tw(H)}" w:hRule="exact"/></w:trPr>` : ''}<w:tc><w:tcPr><w:tcW w:w="${tw(W)}" w:type="dxa"/>${it.vertical ? '<w:textDirection w:val="tbRl"/>' : ''}</w:tcPr>${paras}</w:tc></w:tr></w:tbl>${spacer}`;
  };
  const body = pages.map((p, i) => {
    const content = (bg ? bgXml.replace(/id="ID"/g, () => `id="${pid++}"`) : '') + p.items.map(item).join('');
    return content + (i < pages.length - 1 ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sect}</w:pPr></w:p>` : spacer);
  }).join('');
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${bg ? '<Relationship Id="rIdBg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/bg.jpeg"/>' : ''}</Relationships>`);
  if (bg) zip.file('word/media/bg.jpeg', bg);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${sect}</w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
