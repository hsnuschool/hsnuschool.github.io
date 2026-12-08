// 作品卡 Word：每張卡一頁（頁面＝卡片尺寸），文字為一般段落可直接編輯，QR Code 與底圖為浮動圖片
import { getJSZip } from './loader.js';

const x = s => String(s).replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const tw = v => Math.round(v * 56.6929), emu = v => Math.round(v * 36000);
const FONT_NAME = { kai: '標楷體', serif: '新細明體', sans: '微軟正黑體' };

// cards: [{ blocks: [{ text, pt, bold, color, align, after }], qr: { png, xMm, yMm, sizeMm }, band: { color, hMm } }]
export async function makeCardsDocx(cards, { wMm, hMm, padMm, font = 'sans', bgJpg = null }) {
  const JSZip = await getJSZip(), zip = new JSZip(), fn = FONT_NAME[font] || FONT_NAME.sans;
  const rels = [], media = [];
  let did = 1;
  const addImg = (bytes, ext) => { const id = `rIdImg${media.length + 1}`; media.push({ id, name: `img${media.length + 1}.${ext}`, bytes }); rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${media.length}.${ext}"/>`); return id; };
  const anchor = (rid, xMm, yMm, wM, hM, behind) => `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${behind ? 0 : 2}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(xMm)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(yMm)}</wp:posOffset></wp:positionV><wp:extent cx="${emu(wM)}" cy="${emu(hM)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${did++}" name="pic${did}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${did++}" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(wM)}" cy="${emu(hM)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
  const bgId = bgJpg ? addImg(bgJpg, 'jpeg') : null;
  const sect = `<w:sectPr><w:pgSz w:w="${tw(wMm)}" w:h="${tw(hMm)}"${wMm > hMm ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(padMm)}" w:right="${tw(padMm)}" w:bottom="${tw(padMm * 0.6)}" w:left="${tw(padMm)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
  const run = (t, b) => `<w:r><w:rPr><w:rFonts w:ascii="${fn}" w:eastAsia="${fn}" w:hAnsi="${fn}"/>${b.bold ? '<w:b/>' : ''}<w:color w:val="${(b.color || '#000000').replace('#', '').slice(0, 6)}"/><w:sz w:val="${Math.max(8, Math.round(b.pt * 2))}"/><w:szCs w:val="${Math.max(8, Math.round(b.pt * 2))}"/><w:lang w:eastAsia="zh-TW"/></w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (b, extra = '') => `<w:p><w:pPr>${b.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${b.shade.replace('#', '')}"/>` : ''}<w:spacing w:before="0" w:after="${Math.round((b.after || 0) * 20)}" w:line="${Math.round((b.lh || 1.3) * 240)}" w:lineRule="auto"/>${b.indR ? `<w:ind w:right="${tw(b.indR)}"/>` : ''}<w:jc w:val="${b.align === 'center' ? 'center' : 'left'}"/></w:pPr>${extra}${String(b.text).split('\n').map((l, i) => (i ? '<w:r><w:br/></w:r>' : '') + run(l, b)).join('')}</w:p>`;
  const body = cards.map((c, i) => {
    let extra = '';
    if (bgId) extra += anchor(bgId, 0, 0, wMm, hMm, true);
    if (c.qr) { const id = addImg(c.qr.png, 'png'); extra += anchor(id, c.qr.xMm, c.qr.yMm, c.qr.sizeMm, c.qr.sizeMm, false); }
    const ps = c.blocks.map((b, k) => para(b, k === 0 ? extra : '')).join('') || `<w:p>${extra}</w:p>`;
    return ps + (i < cards.length - 1 ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${sect}</w:pPr></w:p>` : '');
  }).join('');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  media.forEach(m => zip.file('word/media/' + m.name, m.bytes));
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${sect}</w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
