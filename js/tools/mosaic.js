// 馬賽克、模糊、色塊遮蔽：效果直接寫入輸出圖片的像素，無法被移除
import { h, toolHeader, segmented, rangeInput, toast, saveAsFile, splitName } from '../core/ui.js';
import { decodeImage, canvasToBlob, IMAGE_ACCEPT, makeCanvas, releaseCanvas } from '../core/image.js';

let filterOk;
function supportsFilter() {
  if (filterOk == null) { const c = makeCanvas(2, 2).getContext('2d'); filterOk = 'filter' in c && (c.filter = 'blur(1px)', c.filter === 'blur(1px)'); }
  return filterOk;
}

// 在 ctx 上對矩形 r 套用效果（座標為原圖像素）
export function applyEffect(ctx, src, r, mode, strength, W) {
  const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y)), w = Math.max(1, Math.round(r.w)), hh = Math.max(1, Math.round(r.h));
  if (mode === 'black' || mode === 'white') { ctx.fillStyle = mode === 'black' ? '#000' : '#fff'; ctx.fillRect(x, y, w, hh); return; }
  const block = Math.max(4, Math.round(W * strength / 400)); // 依圖片寬度決定格子大小
  if (mode === 'blur' && supportsFilter()) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip();
    // 以「目前畫面」為來源（包含先前的遮蔽），避免重疊時透出原圖
    const pad = block * 3;
    const sx = Math.max(0, x - pad), sy = Math.max(0, y - pad), sw = Math.min(ctx.canvas.width - sx, w + pad * 2), sh = Math.min(ctx.canvas.height - sy, hh + pad * 2);
    const snap = makeCanvas(sw, sh); snap.getContext('2d').drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    ctx.filter = `blur(${block}px)`;
    ctx.drawImage(snap, sx, sy);
    ctx.filter = 'none'; releaseCanvas(snap);
    // 再疊一層低解析度，確保文字完全無法辨識
    const tmp = makeCanvas(Math.max(1, Math.ceil(w / block * 2)), Math.max(1, Math.ceil(hh / block * 2)));
    const tg = tmp.getContext('2d'); tg.imageSmoothingEnabled = true; tg.drawImage(ctx.canvas, x, y, w, hh, 0, 0, tmp.width, tmp.height);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, x, y, w, hh);
    releaseCanvas(tmp); ctx.restore(); return;
  }
  // 馬賽克（不支援模糊的瀏覽器也用此法）
  const cw = Math.max(1, Math.ceil(w / block)), ch = Math.max(1, Math.ceil(hh / block));
  const tmp = makeCanvas(cw, ch), tg = tmp.getContext('2d');
  tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'medium';
  tg.drawImage(ctx.canvas, x, y, w, hh, 0, 0, cw, ch);
  ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(tmp, 0, 0, cw, ch, x, y, w, hh); ctx.restore();
  releaseCanvas(tmp);
}

export function render(root, t) {
  root.append(toolHeader(t, { extra: '在照片或截圖上框選要遮住的地方（姓名、身分證字號、臉、車牌），以馬賽克、模糊或色塊遮蔽。效果會直接寫進輸出的圖片，不是可移除的圖層。' }));
  const st = { mode: 'mosaic', strength: 12 };
  let img = null, file = null, scale = 1, boxes = [], drag = null;
  const canvas = h('canvas', { class: 'cropper-canvas', style: { cursor: 'crosshair' } });
  const g = canvas.getContext('2d');
  const work = makeCanvas(1, 1); // 原尺寸工作畫布

  function rebuild() {
    work.width = img.width; work.height = img.height;
    const wg = work.getContext('2d');
    wg.drawImage(img.source, 0, 0);
    for (const b of boxes) applyEffect(wg, img.source, b, b.mode, b.strength, img.width);
    draw();
  }
  function draw() {
    const maxW = Math.min(stageBox.clientWidth - 20 || 800, 1000), maxH = window.innerHeight * 0.65;
    scale = Math.min(maxW / img.width, maxH / img.height, 1);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = Math.round(img.width * scale) + 'px'; canvas.style.height = Math.round(img.height * scale) + 'px';
    canvas.width = Math.round(img.width * scale * dpr); canvas.height = Math.round(img.height * scale * dpr);
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    g.drawImage(work, 0, 0);
    if (drag) { g.strokeStyle = '#ff4d4f'; g.lineWidth = 2 / scale; g.setLineDash([6 / scale, 4 / scale]); g.strokeRect(drag.x, drag.y, drag.w, drag.h); g.setLineDash([]); }
    countEl.textContent = boxes.length ? `已遮蔽 ${boxes.length} 處` : '尚未框選';
  }
  const pt = e => { const b = canvas.getBoundingClientRect(); return { x: Math.min(Math.max(0, (e.clientX - b.left) / scale), img.width), y: Math.min(Math.max(0, (e.clientY - b.top) / scale), img.height) }; };
  canvas.addEventListener('pointerdown', e => { if (!img) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); const p = pt(e); drag = { x0: p.x, y0: p.y, x: p.x, y: p.y, w: 0, h: 0 }; });
  canvas.addEventListener('pointermove', e => { if (!drag) return; const p = pt(e); Object.assign(drag, { x: Math.min(drag.x0, p.x), y: Math.min(drag.y0, p.y), w: Math.abs(p.x - drag.x0), h: Math.abs(p.y - drag.y0) }); draw(); });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.w * scale > 6 && d.h * scale > 6) { boxes.push({ x: d.x, y: d.y, w: d.w, h: d.h, mode: st.mode, strength: st.strength }); rebuild(); } else draw();
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);

  const countEl = h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '');
  const stageBox = h('div', { class: 'cropper' }, canvas);
  const editor = h('div', { class: 'hidden' });
  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { if (img) img.close(); img = await decodeImage(f); file = f; boxes = []; editor.classList.remove('hidden'); rebuild(); }
    catch (err) { toast(err.message, 'err'); }
  } });

  editor.append(
    h('div', { class: 'tool-bar' },
      segmented([['mosaic', '馬賽克'], ['blur', '模糊'], ['black', '黑色塊'], ['white', '白色塊']], st.mode, v => { st.mode = v; }),
      h('div', { style: { minWidth: '180px' } }, rangeInput(st.strength, 4, 40, 1, v => { st.strength = v; }, v => '強度 ' + v))),
    h('div', { style: { margin: '12px 0 6px' } }, stageBox),
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, countEl,
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => { boxes.pop(); rebuild(); } }, '復原上一步'),
        h('button', { class: 'btn small', onclick: () => { boxes = []; rebuild(); } }, '全部清除'))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary big', onclick: async () => {
        if (!boxes.length) return toast('請先在圖片上框選要遮蔽的地方', 'err');
        const png = /png/i.test(file.type);
        const blob = await canvasToBlob(work, png ? 'image/png' : 'image/jpeg', 0.92);
        await saveAsFile(blob, `${splitName(file.name)[0]}_已遮蔽.${png ? 'png' : 'jpg'}`);
      } }, '儲存遮蔽後的圖片…'),
      h('button', { class: 'btn', onclick: () => pick.click() }, '換一張圖片')),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '輸出的圖片已重新產生，原始像素與 GPS 等附加資訊都不會保留。建議遮蔽範圍比文字稍大一些。'));

  root.append(h('div', { class: 'panel' },
    h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇一張圖片'), h('small', {}, '截圖、證件、照片皆可；只在本機處理'), pick),
    h('div', { style: { marginTop: '14px' } }, editor),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '用法：先選效果，再在圖片上按住拖曳框出範圍；可以框很多處，每一處可用不同效果。')));
  window.addEventListener('resize', () => { if (img && root.isConnected) draw(); });
}
