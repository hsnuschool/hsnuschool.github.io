import { h, toolHeader, field, segmented, rangeInput, numberInput, select, checkbox, toast } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { encodeQR } from '../core/qr-encoder.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';

const FONTS = [
  ['"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif', '黑體'],
  ['"Songti TC","Noto Serif TC","PMingLiU","MingLiU",serif', '明體'],
  ['"Kaiti TC","BiauKai","DFKai-SB",serif', '楷體'],
  ['Arial,Helvetica,sans-serif', 'Arial'],
  ['Georgia,"Times New Roman",serif', 'Georgia'],
  ['"Courier New",monospace', '等寬字'],
];
// 網址浮水印：產生「QR Code／網址文字」的標記圖，之後當成 Logo 貼上
export function makeLinkMark(s) {
  const url = (s.url || '').trim();
  if (!url) return null;
  const font = `600 56px "PingFang TC","Noto Sans TC","Microsoft JhengHei",Arial,sans-serif`;
  const meas = makeCanvas(10, 10).getContext('2d'); meas.font = font;
  const label = (s.linkLabel || url).trim(), tw = Math.ceil(meas.measureText(label).width);
  if (s.linkStyle === 'text') {
    const c = makeCanvas(tw + 24, 84), g = c.getContext('2d');
    g.font = font; g.textBaseline = 'middle'; g.fillStyle = s.color;
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 8; g.fillText(label, 12, 42);
    return c;
  }
  const qr = encodeQR(url, { ecl: 'M' }), mod = 12, quiet = 3, qw = (qr.size + quiet * 2) * mod;
  const withText = s.linkStyle === 'qrtext', pad = 18;
  const W = withText ? Math.max(qw, Math.min(tw, qw * 3.2) + pad * 2) : qw, Hh = qw + (withText ? 84 : 0);
  const c = makeCanvas(W, Hh), g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  const r = 20; g.beginPath(); g.moveTo(r, 0); g.arcTo(W, 0, W, Hh, r); g.arcTo(W, Hh, 0, Hh, r); g.arcTo(0, Hh, 0, 0, r); g.arcTo(0, 0, W, 0, r); g.fill();
  g.fillStyle = '#000000';
  const ox = (W - qw) / 2 + quiet * mod;
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.modules[y][x]) g.fillRect(ox + x * mod, quiet * mod + y * mod, mod, mod);
  if (withText) {
    g.font = font; g.fillStyle = '#14202c'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let t = label; while (g.measureText(t).width > W - pad * 2 && t.length > 1) t = t.slice(0, -1);
    g.fillText(t === label ? t : t.slice(0, -1) + '…', W / 2, qw + 30);
  }
  return c;
}

const POS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

// 在畫布上繪製浮水印，供預覽與輸出共用
export function drawWatermark(g, W, H, s, logo) {
  const base = s.sizeMode === 'relative' ? W * s.size / 100 : s.sizePx;
  let mw, mh, lines = [];
  g.save();
  g.globalAlpha = s.opacity;
  if (s.kind === 'text') {
    lines = (s.text || '').split('\n');
    const fontPx = Math.max(4, base);
    g.font = `${s.bold ? '700' : '400'} ${fontPx}px ${s.font}`;
    mw = Math.max(1, ...lines.map(l => g.measureText(l).width));
    mh = fontPx * 1.25 * lines.length;
    g.fillStyle = s.color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (s.shadow) { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = fontPx * 0.12; }
    if (s.stroke) { g.strokeStyle = s.strokeColor; g.lineWidth = Math.max(1, fontPx * 0.06); g.lineJoin = 'round'; }
  } else {
    if (s.kind === 'link') logo = s._mark;
    if (!logo) { g.restore(); return; }
    mw = Math.max(1, s.sizeMode === 'relative' ? W * s.logoSize / 100 : s.logoPx);
    mh = mw * logo.height / logo.width;
  }
  const drawOne = (cx, cy) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(s.angle * Math.PI / 180);
    if (s.kind === 'text') {
      const lh = mh / lines.length;
      lines.forEach((l, i) => {
        const y = -mh / 2 + lh * (i + 0.5);
        if (s.stroke) g.strokeText(l, 0, y);
        g.fillText(l, 0, y);
      });
    } else g.drawImage(logo.source || logo, -mw / 2, -mh / 2, mw, mh);
    g.restore();
  };
  if (s.tile) {
    const gapX = mw + W * s.gap / 100, gapY = mh + W * s.gap / 100;
    const diag = Math.hypot(W, H);
    g.translate(W / 2, H / 2);
    g.rotate(0);
    let row = 0;
    for (let y = -diag / 2; y < diag / 2 + gapY; y += gapY, row++) {
      const off = row % 2 ? gapX / 2 : 0;
      for (let x = -diag / 2 - off; x < diag / 2 + gapX; x += gapX) drawOne(x, y);
    }
  } else {
    const m = Math.min(W, H) * s.margin / 100;
    const rad = s.angle * Math.PI / 180;
    const bw = Math.abs(mw * Math.cos(rad)) + Math.abs(mh * Math.sin(rad));
    const bh = Math.abs(mw * Math.sin(rad)) + Math.abs(mh * Math.cos(rad));
    let cx, cy;
    if (s.pos === 'custom') { cx = s.x * W; cy = s.y * H; }
    else {
      const col = POS.indexOf(s.pos) % 3, row = Math.floor(POS.indexOf(s.pos) / 3);
      cx = [m + bw / 2, W / 2, W - m - bw / 2][col];
      cy = [m + bh / 2, H / 2, H - m - bh / 2][row];
    }
    drawOne(cx, cy);
  }
  g.restore();
}

export function render(root, t) {
  const s = {
    kind: 'text', text: '© 2026 作者姓名', font: FONTS[0][0], bold: true, color: '#ffffff', opacity: 0.6, angle: 0,
    sizeMode: 'relative', size: 4, sizePx: 48, pos: 'br', x: 0.5, y: 0.5, margin: 3, tile: false, gap: 12,
    logoSize: 15, logoPx: 200, url: '', linkLabel: '', linkStyle: 'qrtext', _mark: null, shadow: true, stroke: false, strokeColor: '#000000', format: 'keep', quality: 0.92,
  };
  let logo = null, previewImg = null, previewFile = null;

  root.append(toolHeader(t, { extra: '自行決定浮水印內容：文字、上傳的 Logo、透明 PNG，或網址／QR Code（讓人掃描看作品集）。可拖曳位置、九宮格定位或滿版重複，並批次套用到多張圖片。' }));

  // 預覽
  const canvas = h('canvas', { 'aria-label': '浮水印預覽，可拖曳調整位置' });
  const previewBox = h('div', { class: 'preview' }, h('p', { class: 'muted', style: { padding: '20px' } }, '加入圖片後會在這裡即時預覽'));
  let raf = 0;
  const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawPreview); };
  function drawPreview() {
    if (!previewImg) return;
    const maxW = 1200;
    const sc = Math.min(1, maxW / previewImg.width);
    canvas.width = Math.round(previewImg.width * sc);
    canvas.height = Math.round(previewImg.height * sc);
    const g = canvas.getContext('2d');
    g.drawImage(previewImg.source, 0, 0, canvas.width, canvas.height);
    const ps = { ...s, sizePx: s.sizePx * sc, logoPx: s.logoPx * sc };
    drawWatermark(g, canvas.width, canvas.height, ps, logo);
    if (!canvas.isConnected) { previewBox.innerHTML = ''; previewBox.append(canvas); }
  }
  let dragging = false;
  const setPos = e => {
    const r = canvas.getBoundingClientRect();
    s.x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    s.y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    s.pos = 'custom'; s.tile = false; tileCheck.querySelector('input').checked = false;
    renderGrid(); redraw();
  };
  canvas.addEventListener('pointerdown', e => { dragging = true; canvas.setPointerCapture(e.pointerId); setPos(e); });
  canvas.addEventListener('pointermove', e => { if (dragging) setPos(e); });
  canvas.addEventListener('pointerup', () => { dragging = false; });

  async function setPreviewFile(f) {
    if (f === previewFile) return;
    previewFile = f;
    if (previewImg) { previewImg.close(); previewImg = null; }
    if (!f) { previewBox.innerHTML = ''; previewBox.append(h('p', { class: 'muted', style: { padding: '20px' } }, '加入圖片後會在這裡即時預覽')); return; }
    try { previewImg = await decodeImage(f); redraw(); } catch (e) { toast('預覽失敗：' + e.message, 'err'); }
  }

  // 設定
  const textBox = h('div', { class: 'fields' },
    field('浮水印文字（可換行）', h('textarea', { rows: 2, style: { minHeight: '64px' }, oninput: e => { s.text = e.target.value; redraw(); } }, s.text), { wide: true }),
    field('字型', select(FONTS, s.font, v => { s.font = v; redraw(); })),
    field('顏色', h('input', { type: 'color', value: s.color, oninput: e => { s.color = e.target.value; redraw(); } })),
    h('div', { class: 'field' }, h('span', {}, '效果'), checkbox('粗體', s.bold, v => { s.bold = v; redraw(); }), checkbox('陰影（深淺背景都清楚）', s.shadow, v => { s.shadow = v; redraw(); }), checkbox('外框', s.stroke, v => { s.stroke = v; redraw(); })),
    field('外框顏色', h('input', { type: 'color', value: s.strokeColor, oninput: e => { s.strokeColor = e.target.value; redraw(); } })));
  const updMark = () => { try { s._mark = makeLinkMark(s); linkErr.textContent = ''; } catch (e) { s._mark = null; linkErr.textContent = e.message; } redraw(); };
  const linkErr = h('small', { class: 'muted', style: { color: 'var(--danger, #c0392b)' } });
  const linkBox = h('div', { class: 'fields hidden' },
    field('網址', h('input', { type: 'url', placeholder: 'https://… （太長的網址建議先用本站「短網址」縮短）', oninput: e => { s.url = e.target.value; updMark(); } }), { wide: true }),
    field('顯示方式', select([['qrtext', 'QR Code＋網址文字'], ['qr', '只有 QR Code'], ['text', '只有網址文字']], s.linkStyle, v => { s.linkStyle = v; updMark(); })),
    field('顯示文字（選填）', h('input', { type: 'text', placeholder: '留空就顯示網址本身，例如：作品集 hsnu.link/abc', oninput: e => { s.linkLabel = e.target.value; updMark(); } })),
    h('p', { class: 'muted wide', style: { fontSize: '.82rem', margin: 0 } }, '要讓人掃描時，QR Code 透明度建議 80% 以上、寬度至少約圖片的 12%，並放在角落不要旋轉。網址文字的顏色沿用「文字」分頁的顏色設定。'),
    linkErr);
  const logoInfo = h('small', { class: 'muted' }, '尚未選擇（建議使用透明背景 PNG）');
  const logoBox = h('div', { class: 'fields hidden' },
    h('label', { class: 'field wide' }, h('span', {}, 'Logo／圖片'),
      h('input', { type: 'file', accept: 'image/*', onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        try { if (logo) logo.close(); logo = await decodeImage(f); logoInfo.textContent = `${f.name}（${logo.width}×${logo.height}）`; redraw(); } catch (err) { toast(err.message, 'err'); }
      } }), logoInfo));

  const sizeLabel = h('span', {}, '大小（圖片寬度的 %）');
  const sizeRel = rangeInput(s.size, 0.5, 30, 0.5, v => { s.size = v; redraw(); }, v => v + '%');
  const sizeFix = numberInput(s.sizePx, { min: 4 }, v => { s.sizePx = v || 4; redraw(); });
  const logoRel = rangeInput(s.logoSize, 2, 80, 1, v => { s.logoSize = v; redraw(); }, v => v + '%');
  const logoFix = numberInput(s.logoPx, { min: 8 }, v => { s.logoPx = v || 8; redraw(); });
  function sync() {
    const txt = s.kind === 'text', rel = s.sizeMode === 'relative';
    const nm = s.kind === 'link' ? '浮水印' : 'Logo';
    sizeLabel.textContent = txt ? (rel ? '字體大小（圖片寬度的 %）' : '字體大小（px）') : (rel ? `${nm}寬度（圖片寬度的 %）` : `${nm}寬度（px）`);
    sizeRel.classList.toggle('hidden', !(txt && rel)); sizeFix.classList.toggle('hidden', !(txt && !rel));
    logoRel.classList.toggle('hidden', !(!txt && rel)); logoFix.classList.toggle('hidden', !(!txt && !rel));
  }
  const grid = h('div', { class: 'grid9', role: 'group', 'aria-label': '九宮格位置' });
  const POS_LABEL = { tl: '左上', tc: '上', tr: '右上', ml: '左', mc: '中央', mr: '右', bl: '左下', bc: '下', br: '右下' };
  function renderGrid() {
    grid.innerHTML = '';
    for (const p of POS) grid.append(h('button', { type: 'button', 'aria-label': POS_LABEL[p], title: POS_LABEL[p], 'aria-pressed': String(s.pos === p && !s.tile), onclick: () => { s.pos = p; s.tile = false; tileCheck.querySelector('input').checked = false; renderGrid(); redraw(); } }));
  }
  renderGrid();
  const tileCheck = checkbox('滿版重複排列', s.tile, v => { s.tile = v; renderGrid(); redraw(); });

  const opRange = rangeInput(s.opacity, 0.05, 1, 0.05, v => { s.opacity = v; redraw(); }, v => Math.round(v * 100) + '%');
  const settings = h('div', { class: 'panel' },
    h('h3', {}, '浮水印內容'),
    segmented([['text', '文字'], ['image', '圖片／Logo'], ['link', '網址／QR Code']], s.kind, v => { s.kind = v; textBox.classList.toggle('hidden', v !== 'text'); logoBox.classList.toggle('hidden', v !== 'image'); linkBox.classList.toggle('hidden', v !== 'link'); if (v === 'link' && s.opacity < 0.8) { s.opacity = 0.9; const r = opRange.querySelector('input'); r.value = 0.9; r.dispatchEvent(new Event('input')); } sync(); redraw(); }),
    h('div', { style: { marginTop: '12px' } }, textBox, logoBox, linkBox),
    h('h3', { style: { marginTop: '18px' } }, '外觀與位置'),
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, h('span', {}, '批次尺寸方式'), segmented([['relative', '依圖片等比例'], ['fixed', '固定像素']], s.sizeMode, v => { s.sizeMode = v; sync(); redraw(); })),
      h('div', { class: 'field' }, sizeLabel, sizeRel, sizeFix, logoRel, logoFix),
      h('div', { class: 'field' }, h('span', {}, '透明度'), opRange),
      h('div', { class: 'field' }, h('span', {}, '角度'), rangeInput(s.angle, -90, 90, 1, v => { s.angle = v; redraw(); }, v => v + '°')),
      h('div', { class: 'field' }, h('span', {}, '位置（也可直接在預覽圖上拖曳）'), grid, tileCheck),
      h('div', { class: 'field' }, h('span', {}, '邊距／滿版間距'), rangeInput(s.margin, 0, 15, 0.5, v => { s.margin = v; s.gap = v * 4; redraw(); }, v => v + '%')),
      field('輸出格式', select([['keep', '與原圖相同'], ['jpg', 'JPG'], ['png', 'PNG']], s.format, v => { s.format = v; }))),
  );

  sync();
  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel', style: { position: 'sticky', top: '76px' } }, h('h3', {}, '即時預覽'), previewBox, h('p', { class: 'muted', style: { fontSize: '.85rem', marginTop: '8px' } }, '預覽第一張圖片。批次輸出時，「依圖片等比例」會讓不同尺寸的照片看起來一樣大小。'))));

  const batch = createBatch({
    accept: IMAGE_ACCEPT, hint: '支援 JPG、PNG、WebP、HEIC', defaultPattern: '{name}{n}', zipName: '浮水印.zip', showSaving: false,
    filter: f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name),
    onChange: files => setPreviewFile(files[0] || null),
    validate: () => (s.kind === 'link' && !s._mark ? '請先輸入網址' : s.kind === 'image' && !logo ? '請先選擇 Logo 圖片' : s.kind === 'text' && !s.text.trim() ? '請輸入浮水印文字' : ''),
    process: async (file, ctx) => {
      const img = await decodeImage(file);
      const c = makeCanvas(img.width, img.height);
      const g = c.getContext('2d');
      let type = s.format === 'png' ? 'image/png' : s.format === 'jpg' ? 'image/jpeg' : /png/i.test(file.type) ? 'image/png' : /webp/i.test(file.type) ? 'image/webp' : 'image/jpeg';
      if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img.source, 0, 0);
      img.close();
      drawWatermark(g, c.width, c.height, s, logo);
      const blob = await canvasToBlob(c, type, s.quality);
      releaseCanvas(c);
      return [{ name: ctx.outName({ 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[type]), blob }];
    },
  });
  root.append(h('div', { class: 'panel' }, batch.el));
}
