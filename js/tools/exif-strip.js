import { h, toolHeader } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { decodeImage, drawToCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';

// 讀取 JPEG EXIF 中的方向、GPS、相機型號
export function readExif(bytes) {
  const info = { orientation: 1, gps: false, camera: '', hasExif: false };
  if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return info;
  let p = 2;
  while (p + 4 < bytes.length) {
    if (bytes[p] !== 0xFF) break;
    const marker = bytes[p + 1];
    if (marker === 0xDA || marker === 0xD9) break;
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (marker === 0xE1 && String.fromCharCode(...bytes.slice(p + 4, p + 8)) === 'Exif') {
      info.hasExif = true;
      try { parseTiff(bytes, p + 10, info); } catch { }
    }
    p += 2 + len;
  }
  return info;
}
function parseTiff(b, start, info) {
  const le = b[start] === 0x49;
  const u16 = o => le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
  const u32 = o => le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const ifd = start + u32(start + 4);
  const n = u16(ifd);
  let make = '', model = '';
  const str = (cnt, off) => { const o = cnt > 4 ? start + u32(off) : off; return String.fromCharCode(...b.slice(o, o + cnt)).replace(/\0.*$/, '').trim(); };
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12, tag = u16(e), cnt = u32(e + 4);
    if (tag === 0x0112) info.orientation = u16(e + 8);
    if (tag === 0x8825) info.gps = true;
    if (tag === 0x010F) make = str(cnt, e + 8);
    if (tag === 0x0110) model = str(cnt, e + 8);
  }
  info.camera = [make, model].filter(Boolean).join(' ');
}

// 無損移除 JPEG 的 APP1(EXIF/XMP)、APP13(IPTC)、COM 區段，保留 ICC 色彩設定檔
export function stripJpeg(bytes, orientation = 1) {
  const out = [bytes.slice(0, 2)];
  if (orientation > 1 && orientation <= 8) {
    // 最小 EXIF：Exif\0\0 + TIFF(II) + 1 個 IFD 項目（Orientation）
    const app1 = new Uint8Array([0xFF, 0xE1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2A, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0]);
    out.push(app1);
  }
  let p = 2;
  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xFF) throw new Error('JPEG 結構異常');
    const marker = bytes[p + 1];
    if (marker === 0xDA) { out.push(bytes.slice(p)); break; }
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    const seg = bytes.slice(p, p + 2 + len);
    if (!(marker === 0xE1 || marker === 0xED || marker === 0xFE || (marker >= 0xE3 && marker <= 0xEF && marker !== 0xEE))) out.push(seg);
    p += 2 + len;
  }
  return new Blob(out, { type: 'image/jpeg' });
}

// 移除 PNG 的文字與 EXIF 區塊
export function stripPng(bytes) {
  const keep = [bytes.slice(0, 8)];
  let p = 8, removed = false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(...bytes.slice(p + 4, p + 8));
    const total = 12 + len;
    if (['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(type)) removed = true;
    else keep.push(bytes.slice(p, p + total));
    p += total;
    if (type === 'IEND') break;
  }
  return { blob: new Blob(keep, { type: 'image/png' }), removed };
}

export function render(root, t) {
  root.append(toolHeader(t, { extra: '手機照片常含拍攝地點 GPS、拍攝時間與手機型號。分享到網路前先清除，保護自己與學生的隱私。' }));
  root.append(h('div', { class: 'note' }, 'JPG、PNG 採「無損清除」：只拿掉附加資訊，畫質完全不變。若照片需要依 EXIF 轉正方向，或是 WebP、HEIC，則會以高畫質重新輸出。'));
  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '支援 JPG、PNG、WebP、HEIC，可一次選多張', defaultPattern: '{name}{n}', zipName: '已清除定位資訊.zip',
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    process: async (file, ctx) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8;
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
      if (isJpg) {
        const info = readExif(bytes);
        const found = [info.gps && 'GPS 定位', info.camera && '相機：' + info.camera, info.hasExif && 'EXIF'].filter(Boolean);
        if (info.orientation === 1) {
          ctx.note(found.length ? '已清除：' + found.join('、') : '原本就沒有 EXIF 資訊');
          return [{ name: ctx.outName('jpg'), blob: stripJpeg(bytes) }];
        }
        // 只保留「照片方向」一項，其餘全部清除，畫質不變
        ctx.note('已清除：' + found.join('、') + '（僅保留照片方向，畫質不變）');
        return [{ name: ctx.outName('jpg'), blob: stripJpeg(bytes, info.orientation) }];
      }
      if (isPng) {
        const r = stripPng(bytes);
        ctx.note(r.removed ? '已清除 PNG 文字與附加資訊' : '原本就沒有附加資訊');
        return [{ name: ctx.outName('png'), blob: r.blob }];
      }
      const img = await decodeImage(file);
      const webp = /webp/i.test(file.type);
      const type = webp ? 'image/webp' : 'image/jpeg';
      const c = drawToCanvas(img, img.width, img.height, { background: webp ? null : '#fff' }); img.close();
      const blob = await canvasToBlob(c, type, 0.95); releaseCanvas(c);
      ctx.note('已重新輸出，不含任何附加資訊');
      return [{ name: ctx.outName(webp ? 'webp' : 'jpg'), blob }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
