// 梗圖產生器：自己的圖片＋可拖曳的文字（白字黑邊經典款、上下白邊字幕款），本機產生
import { h, toolHeader, field, select, segmented, rangeInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';

const FONTS = {
  bold: '900 {s}px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif',
  round: '800 {s}px "Yuanti TC","jf open 粉圓","PingFang TC","Microsoft JhengHei",sans-serif',
  serif: '900 {s}px "Songti TC","Noto Serif TC","PMingLiU",serif',
  impact: '400 {s}px Impact,"Arial Black","PingFang TC","Microsoft JhengHei",sans-serif',
};
const STYLES = {
  classic: { label: '白字黑邊', color: '#ffffff', stroke: '#000000', strokeW: 14 },
  black: { label: '黑字白邊', color: '#111111', stroke: '#ffffff', strokeW: 14 },
  yellow: { label: '黃字黑邊', color: '#ffd60a', stroke: '#000000', strokeW: 14 },
  plain: { label: '黑字（無邊）', color: '#111111', stroke: '#000000', strokeW: 0 },
};

export function render(root, t) {
  const s = { img: null, frame: 'overlay', barRatio: 18, barColor: '#ffffff', sel: 0, boxes: [] };
  const newBox = (text, y) => ({ text, x: 0.5, y, size: 9, font: 'bold', style: 'classic', color: STYLES.classic.color, stroke: STYLES.classic.stroke, strokeW: STYLES.classic.strokeW, width: 92 });
  s.boxes = [newBox('上面的字', 0.1), newBox('下面的字', 0.9)];

  root.append(toolHeader(t, { extra: '用自己的照片或圖片做梗圖：上下文字、可拖曳的文字框、白字黑邊或上下白邊字幕。全部在你的裝置上處理。' }));

  const cv = h('canvas', { class: 'ct-page meme-cv' });
  const empty = h('p', { class: 'muted', style: { padding: '40px 10px', textAlign: 'center' } }, '選擇一張圖片開始（沒有圖片也可以先用純色底）');
  let geo = null; // 版面資訊

  function dims() {
    const iw = s.img ? s.img.width : 1200, ih = s.img ? s.img.height : 900;
    const k = Math.min(1, 2000 / Math.max(iw, ih)), W = Math.round(iw * k), IH = Math.round(ih * k);
    const bar = s.frame === 'bars' ? Math.round(W * s.barRatio / 100) : 0;
    return { W, H: IH + bar * 2, IH, bar };
  }
  function draw(g, D, guides = false) {
    g.fillStyle = s.frame === 'bars' ? s.barColor : '#ffffff'; g.fillRect(0, 0, D.W, D.H);
    if (s.img) g.drawImage(s.img.source, 0, D.bar, D.W, D.IH); else { g.fillStyle = '#9db7d0'; g.fillRect(0, D.bar, D.W, D.IH); }
    const rects = [];
    s.boxes.forEach((b, i) => {
      const size = D.W * b.size / 100, maxW = D.W * b.width / 100;
      g.font = FONTS[b.font].replace('{s}', size); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      const lines = [];
      for (const para of String(b.text).split('\n')) { let line = ''; for (const ch of para) { if (g.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; } else line += ch; } lines.push(line); }
      const lh = size * 1.18, cx = b.x * D.W, cy = b.y * D.H, y0 = cy - (lines.length - 1) * lh / 2;
      lines.forEach((l, k) => {
        if (b.strokeW) { g.strokeStyle = b.stroke; g.lineWidth = size * b.strokeW / 100; g.strokeText(l, cx, y0 + k * lh); }
        g.fillStyle = b.color; g.fillText(l, cx, y0 + k * lh);
      });
      const w = Math.max(...lines.map(l => g.measureText(l).width), size), hh = lines.length * lh;
      rects[i] = { x: cx - w / 2 - size * 0.2, y: cy - hh / 2, w: w + size * 0.4, h: hh };
      if (guides) { g.save(); g.setLineDash([12, 8]); g.lineWidth = Math.max(2, D.W / 500); g.strokeStyle = i === s.sel ? 'rgba(31,127,209,.95)' : 'rgba(31,127,209,.35)'; g.strokeRect(rects[i].x, rects[i].y, rects[i].w, rects[i].h); g.restore(); }
    });
    return rects;
  }
  let scale = 1, rects = [];
  function preview() {
    const D = dims(), boxW = Math.max(260, (cv.parentElement?.clientWidth || 520) - 24), sc = Math.min(boxW / D.W, 640 / D.H, 1), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(D.W * sc * dpr); cv.height = Math.round(D.H * sc * dpr); cv.style.width = Math.round(D.W * sc) + 'px'; cv.style.height = Math.round(D.H * sc) + 'px';
    const g = cv.getContext('2d'); g.setTransform(sc * dpr, 0, 0, sc * dpr, 0, 0);
    rects = draw(g, D, true); scale = sc; geo = D;
  }
  // 拖曳文字
  let drag = null;
  const pt = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / scale, (e.clientY - b.top) / scale]; };
  cv.addEventListener('pointerdown', e => {
    const [x, y] = pt(e); const i = rects.findIndex(r => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    if (i < 0) return; e.preventDefault(); cv.setPointerCapture(e.pointerId); s.sel = i; drag = { x, y, bx: s.boxes[i].x, by: s.boxes[i].y }; renderEditor(); preview();
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) { const [x, y] = pt(e); cv.style.cursor = rects.some(r => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) ? 'move' : 'default'; return; }
    const [x, y] = pt(e), b = s.boxes[s.sel]; b.x = Math.max(0, Math.min(1, drag.bx + (x - drag.x) / geo.W)); b.y = Math.max(0, Math.min(1, drag.by + (y - drag.y) / geo.H)); preview();
  });
  cv.addEventListener('pointerup', () => { drag = null; });

  // 文字框編輯
  const editor = h('div', {});
  function renderEditor() {
    editor.innerHTML = '';
    editor.append(h('div', { class: 'ct-list' }, s.boxes.map((b, i) => h('button', { class: 'chip' + (i === s.sel ? ' on' : ''), onclick: () => { s.sel = i; renderEditor(); preview(); } }, (b.text.split('\n')[0] || '（空白）').slice(0, 10))),
      h('button', { class: 'chip add', onclick: () => { s.boxes.push(newBox('新的文字', 0.5)); s.sel = s.boxes.length - 1; renderEditor(); preview(); } }, '＋ 新增文字')));
    const b = s.boxes[s.sel]; if (!b) return;
    editor.append(
      h('textarea', { rows: 2, style: { width: '100%', marginTop: '10px', fontSize: '18px' }, oninput: e => { b.text = e.target.value; preview(); chipsText(); } }, b.text),
      h('div', { class: 'fields', style: { marginTop: '8px' } },
        h('div', { class: 'field' }, h('span', {}, '字樣'), segmented(Object.entries(STYLES).map(([k, v]) => [k, v.label]), b.style, v => { Object.assign(b, { style: v, color: STYLES[v].color, stroke: STYLES[v].stroke, strokeW: STYLES[v].strokeW }); renderEditor(); preview(); })),
        field('字型', select([['bold', '粗黑體'], ['round', '圓體'], ['serif', '粗明體'], ['impact', 'Impact（英文）']], b.font, v => { b.font = v; preview(); })),
        h('div', { class: 'field' }, h('span', {}, '大小'), rangeInput(b.size, 3, 22, 0.5, v => { b.size = v; preview(); })),
        h('div', { class: 'field' }, h('span', {}, '換行寬度'), rangeInput(b.width, 30, 100, 1, v => { b.width = v; preview(); }, v => v + '%')),
        field('文字顏色', h('input', { type: 'color', value: b.color, oninput: e => { b.color = e.target.value; preview(); } })),
        field('外框顏色', h('input', { type: 'color', value: b.stroke, oninput: e => { b.stroke = e.target.value; preview(); } })),
        h('div', { class: 'field' }, h('span', {}, '外框粗細'), rangeInput(b.strokeW, 0, 30, 1, v => { b.strokeW = v; preview(); }))),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => { b.x = 0.5; preview(); } }, '水平置中'),
        h('button', { class: 'btn small', onclick: () => { s.boxes.splice(s.sel, 1); s.sel = Math.max(0, s.sel - 1); renderEditor(); preview(); } }, '刪除這段文字')));
  }
  const chipsText = () => { const chips = editor.querySelectorAll('.ct-list .chip:not(.add)'); s.boxes.forEach((b, i) => { if (chips[i]) chips[i].textContent = (b.text.split('\n')[0] || '（空白）').slice(0, 10); }); };

  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { if (s.img) s.img.close?.(); s.img = await decodeImage(f); empty.classList.add('hidden'); preview(); } catch (err) { toast(err.message, 'err'); } } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇或拖曳圖片'), h('small', {}, '也可以直接 Ctrl＋V 貼上截圖'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) { s.img = await decodeImage(f); empty.classList.add('hidden'); preview(); } });
  const onPaste = async e => { if (!root.isConnected) { window.removeEventListener('paste', onPaste); return; } const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); s.img = await decodeImage(f); empty.classList.add('hidden'); preview(); } };
  window.addEventListener('paste', onPaste);

  const barBox = h('div', { class: 'fields hidden' },
    h('div', { class: 'field' }, h('span', {}, '白邊高度'), rangeInput(s.barRatio, 8, 40, 1, v => { s.barRatio = v; preview(); }, v => v + '%')),
    field('白邊顏色', h('input', { type: 'color', value: s.barColor, oninput: e => { s.barColor = e.target.value; preview(); } })));
  const settings = h('div', { class: 'panel' }, drop,
    h('h3', { style: { marginTop: '18px' } }, '版型'),
    segmented([['overlay', '字壓在圖上'], ['bars', '上下白邊字幕']], s.frame, v => {
      s.frame = v; barBox.classList.toggle('hidden', v !== 'bars');
      if (v === 'bars') { const D = dims(); s.boxes.forEach((b, i) => { if (i < 2) { Object.assign(b, { style: 'plain', color: '#111111', stroke: '#000000', strokeW: 0, y: i === 0 ? D.bar / 2 / D.H : 1 - D.bar / 2 / D.H }); } }); }
      else s.boxes.forEach((b, i) => { if (i < 2) Object.assign(b, { style: 'classic', color: '#ffffff', stroke: '#000000', strokeW: 14, y: i === 0 ? 0.1 : 0.9 }); });
      renderEditor(); preview();
    }),
    barBox,
    h('h3', { style: { marginTop: '18px' } }, '文字（在預覽上直接拖曳移動）'), editor,
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => saveAsFile(async () => { const D = dims(), c = makeCanvas(D.W, D.H); draw(c.getContext('2d'), D); const b = await canvasToBlob(c, 'image/png'); releaseCanvas(c); return b; }, '梗圖.png') }, '儲存 PNG…'),
      h('button', { class: 'btn', onclick: () => saveAsFile(async () => { const D = dims(), c = makeCanvas(D.W, D.H); draw(c.getContext('2d'), D); const b = await canvasToBlob(c, 'image/jpeg', 0.9); releaseCanvas(c); return b; }, '梗圖.jpg') }, '儲存 JPG…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '提醒：請使用自己拍的照片或有授權的圖片；用到別人的照片（尤其是同學、老師）請先取得同意，也不要拿來嘲笑或攻擊他人。'));

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel collage-pv' }, h('h3', { style: { marginTop: 0 } }, '預覽'), h('div', { class: 'ec-box' }, empty, cv))));
  renderEditor(); preview();
  window.addEventListener('resize', () => { if (root.isConnected) preview(); });
}
