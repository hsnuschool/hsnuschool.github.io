// 在 PDF 頁面上加文字／圖片（支援中文：文字先畫成高解析度 PNG 再嵌入，不需內嵌大型字型檔）
import { makeCanvas, releaseCanvas, canvasToBlob } from './image.js';

const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei","Heiti TC",sans-serif';

// 把文字畫成透明 PNG；sizePt 為 PDF 點數，回傳 { bytes, wPt, hPt }
export async function textToPng(text, { sizePt = 12, color = '#000000', bold = false, angle = 0, scale = 4, font = FONT } = {}) {
  const px = sizePt * scale;
  const m = makeCanvas(1, 1).getContext('2d');
  m.font = `${bold ? 700 : 400} ${px}px ${font}`;
  const lines = String(text).split('\n');
  const tw = Math.max(1, ...lines.map(l => m.measureText(l).width));
  const lh = px * 1.25, th = lh * lines.length;
  const rad = angle * Math.PI / 180;
  const W = Math.ceil(Math.abs(tw * Math.cos(rad)) + Math.abs(th * Math.sin(rad))) + 4;
  const H = Math.ceil(Math.abs(tw * Math.sin(rad)) + Math.abs(th * Math.cos(rad))) + 4;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.translate(W / 2, H / 2); g.rotate(-rad);
  g.font = m.font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, 0, -th / 2 + lh * (i + 0.5)));
  const blob = await canvasToBlob(c, 'image/png');
  releaseCanvas(c);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), wPt: W / scale, hPt: H / scale };
}

// 頁面「看到的」尺寸（考慮頁面旋轉）
export function visualSize(page) {
  const { width, height } = page.getSize();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  return r % 180 ? { w: height, h: width, r } : { w: width, h: height, r };
}

// 以「看到的」座標（左下為原點）放置圖片，自動抵銷頁面旋轉，讓圖片看起來是正的
export function drawVisual(PDFLib, page, image, vx, vy, w, h, opacity = 1) {
  const { width: W, height: H } = page.getSize();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  let x = vx, y = vy, rot = 0;
  if (r === 90) { x = W - vy; y = vx; rot = 90; }
  else if (r === 180) { x = W - vx; y = H - vy; rot = 180; }
  else if (r === 270) { x = vy; y = H - vx; rot = 270; }
  page.drawImage(image, { x, y, width: w, height: h, rotate: PDFLib.degrees(rot), opacity });
}

// 依九宮格位置計算放置點（以看到的頁面座標）
export function anchorPos(pos, pw, ph, w, h, margin) {
  const col = { l: 0, c: 1, r: 2 }[pos[1]], row = { t: 0, m: 1, b: 2 }[pos[0]];
  const x = [margin, (pw - w) / 2, pw - margin - w][col];
  const y = [ph - margin - h, (ph - h) / 2, margin][row];
  return { x, y };
}
