// PDF 加簽名：手機手寫簽名、上傳簽名圖、文字／日期，拖曳擺放、可複製到每頁；原頁面文字與向量保持不變
import { h, toolHeader, field, select, toast, saveAsFile, splitName } from '../core/ui.js';
import { getPDFLib, getPdfjs, PDF_DOC_OPTS } from '../core/loader.js';
import { textToPng, visualSize, drawVisual } from '../core/pdf-draw.js';
import { makeCanvas, releaseCanvas, canvasToBlob } from '../core/image.js';

export function render(root, t) {
  const s = { file: null, bytes: null, doc: null, pages: 0, pi: 0, sigs: [], items: [], sel: -1 };
  let uid = 1;
  root.append(toolHeader(t, { extra: '在 PDF 上加入手寫簽名（手機可以直接用手指簽）、簽名圖片或文字日期，拖曳到要的位置。原本頁面的文字與向量不會被轉成圖片；檔案和簽名只在這台裝置上處理，不儲存、不上傳。' }));

  // ── 開啟 PDF ──
  const pick = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'hidden', onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) openPdf(f); } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇 PDF'), h('small', {}, '或拖曳到這裡'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) openPdf(f); });
  const fileInfo = h('div', { class: 'muted', style: { fontSize: '.88rem' } });
  async function openPdf(f) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const pdfjs = await getPdfjs();
      const doc = await pdfjs.getDocument({ data: bytes.slice(), ...PDF_DOC_OPTS }).promise;
      if (s.doc) s.doc.destroy();
      Object.assign(s, { file: f, bytes, doc, pages: doc.numPages, pi: 0, items: [], sel: -1 });
      fileInfo.textContent = `${f.name}　共 ${doc.numPages} 頁`;
      work.classList.remove('hidden');
      renderPage();
    } catch (err) { toast(/password/i.test(err.message) ? '這份 PDF 有密碼保護，請先解除密碼再簽名' : '無法開啟：' + err.message, 'err'); }
  }

  // ── 簽名庫 ──
  const lib = h('div', { class: 'sg-lib' });
  function renderLib() {
    lib.innerHTML = '';
    if (!s.sigs.length) lib.append(h('p', { class: 'muted', style: { margin: 0, fontSize: '.88rem' } }, '還沒有簽名。先按上面的按鈕寫一個，之後點一下簽名就會放到目前這一頁。'));
    s.sigs.forEach((g, i) => lib.append(h('div', { class: 'sg-thumb' },
      h('img', { src: g.url, alt: '簽名', onclick: () => place(g) }),
      h('button', { class: 'sg-x', title: '刪除', onclick: () => { URL.revokeObjectURL(g.url); s.sigs.splice(i, 1); s.items = s.items.filter(it => it.sig !== g); renderLib(); renderItems(); } }, '×'))));
  }
  async function addSig(blob, wPt, hPt, kind) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const g = { id: uid++, bytes, url: URL.createObjectURL(blob), ratio: wPt / hPt, wPt, kind };
    s.sigs.push(g); renderLib();
    if (s.doc) place(g);
    return g;
  }

  // 手寫板（全螢幕，手機橫拿更好寫）
  function openPad() {
    let color = '#111111', width = 3, strokes = [], cur = null;
    const cv = h('canvas', { class: 'sg-pad' });
    const ov = h('div', { class: 'sg-ov' });
    const close = () => { ov.remove(); document.body.style.overflow = ''; window.removeEventListener('resize', fit); };
    const colorBtns = [['#111111', '黑'], ['#1a3fa6', '藍']].map(([c, l]) => h('button', { class: 'chip' + (c === color ? ' on' : ''), onclick: e => { color = c; colorBtns.forEach(b => b.classList.remove('on')); e.target.classList.add('on'); } }, l));
    const wBtns = [[2, '細'], [3, '中'], [5, '粗']].map(([w, l]) => h('button', { class: 'chip' + (w === width ? ' on' : ''), onclick: e => { width = w; wBtns.forEach(b => b.classList.remove('on')); e.target.classList.add('on'); } }, l));
    ov.append(h('div', { class: 'sg-box' },
      h('div', { class: 'sg-bar' }, h('b', {}, '在框內簽名'), h('span', { class: 'row', style: { gap: '4px' } }, ...colorBtns, h('span', { style: { width: '8px' } }), ...wBtns)),
      h('div', { class: 'sg-padwrap' }, cv, h('div', { class: 'sg-line' }), h('span', { class: 'sg-hint' }, '手機可以橫著拿，比較好寫')),
      h('div', { class: 'sg-bar' },
        h('span', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => { strokes.pop(); redraw(); } }, '復原'), h('button', { class: 'btn small', onclick: () => { strokes = []; redraw(); } }, '清除')),
        h('span', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: close }, '取消'), h('button', { class: 'btn primary small', onclick: done }, '完成')))));
    document.body.append(ov); document.body.style.overflow = 'hidden';
    let W = 0, H = 0, dpr = 1;
    function fit() { const r = cv.getBoundingClientRect(); dpr = Math.min(3, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); redraw(); }
    function drawStroke(g, st, k = 1) {
      const p = st.pts; g.strokeStyle = st.color; g.fillStyle = st.color; g.lineCap = 'round'; g.lineJoin = 'round';
      if (p.length === 1) { g.beginPath(); g.arc(p[0][0] * k, p[0][1] * k, st.w * k / 2, 0, 7); g.fill(); return; }
      for (let i = 1; i < p.length; i++) {
        const [x0, y0, w0] = p[i - 1], [x1, y1, w1] = p[i];
        g.lineWidth = st.w * k * (w0 + w1) / 2; g.beginPath();
        if (i > 1) { const [xa, ya] = p[i - 2]; g.moveTo((xa + x0) / 2 * k, (ya + y0) / 2 * k); g.quadraticCurveTo(x0 * k, y0 * k, (x0 + x1) / 2 * k, (y0 + y1) / 2 * k); }
        else { g.moveTo(x0 * k, y0 * k); g.lineTo((x0 + x1) / 2 * k, (y0 + y1) / 2 * k); }
        g.stroke();
      }
      const [xl, yl] = p[p.length - 1], [xp, yp] = p[p.length - 2]; g.lineWidth = st.w * k * p[p.length - 1][2]; g.beginPath(); g.moveTo((xp + xl) / 2 * k, (yp + yl) / 2 * k); g.lineTo(xl * k, yl * k); g.stroke();
    }
    function redraw() { const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); strokes.forEach(st => drawStroke(g, st)); if (cur) drawStroke(g, cur); }
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let last = 0;
    cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); cur = { color, w: width, pts: [[x, y, 1]] }; last = performance.now(); redraw(); });
    cv.addEventListener('pointermove', e => {
      if (!cur) return; const [x, y] = pos(e), p = cur.pts[cur.pts.length - 1], d = Math.hypot(x - p[0], y - p[1]); if (d < 1.2) return;
      const now = performance.now(), v = d / Math.max(1, now - last); last = now;
      const pr = e.pressure && e.pointerType === 'pen' ? 0.5 + e.pressure : Math.max(0.55, Math.min(1.25, 1.3 - v * 0.35)); // 寫快一點線條細一點
      cur.pts.push([x, y, p[2] * 0.6 + pr * 0.4]); redraw();
    });
    const end = () => { if (cur) { strokes.push(cur); cur = null; redraw(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    window.addEventListener('resize', fit); requestAnimationFrame(fit);
    async function done() {
      if (!strokes.length) { toast('還沒有簽名喔'); return; }
      // 裁到簽名範圍，用 4 倍解析度輸出透明 PNG
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      strokes.forEach(st => st.pts.forEach(([x, y]) => { x0 = Math.min(x0, x - st.w * 2); y0 = Math.min(y0, y - st.w * 2); x1 = Math.max(x1, x + st.w * 2); y1 = Math.max(y1, y + st.w * 2); }));
      const k = 4, bw = Math.max(4, x1 - x0), bh = Math.max(4, y1 - y0);
      const c = makeCanvas(Math.round(bw * k), Math.round(bh * k)), g = c.getContext('2d');
      g.translate(-x0 * k, -y0 * k); strokes.forEach(st => drawStroke(g, st, k));
      const blob = await canvasToBlob(c, 'image/png'); releaseCanvas(c);
      close();
      // 預設寬度：手寫板上的寬度 ×0.45 pt，約 4–6 公分
      const wPt = Math.min(200, Math.max(60, bw * 0.45));
      await addSig(blob, wPt, wPt * bh / bw, 'hand');
    }
  }
  // 上傳簽名圖
  const imgPick = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const bmp = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const W = Math.round(bmp.width * k), H = Math.round(bmp.height * k), c = makeCanvas(W, H), g = c.getContext('2d');
      g.drawImage(bmp, 0, 0, W, H);
      if (whiteOff.checked) { // 把接近白色的背景變透明（拍照的簽名）
        const d = g.getImageData(0, 0, W, H), a = d.data;
        for (let i = 0; i < a.length; i += 4) { const l = (a[i] + a[i + 1] + a[i + 2]) / 3; if (l > 200) a[i + 3] = 0; else if (l > 150) a[i + 3] = Math.round(a[i + 3] * (200 - l) / 50); }
        g.putImageData(d, 0, 0);
      }
      const blob = await canvasToBlob(c, 'image/png'); releaseCanvas(c);
      const wPt = 130; await addSig(blob, wPt, wPt * H / W, 'img');
    } catch (err) { toast('圖片讀取失敗：' + err.message, 'err'); }
  } });
  const whiteOff = h('input', { type: 'checkbox', checked: true });
  // 文字
  const today = () => { const d = new Date(); return `${d.getFullYear() - 1911} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`; };
  const txtIn = h('input', { type: 'text', placeholder: '例如：姓名、職稱，或日期' });
  let txtSize = '14', txtColor = '#111111';
  async function addText(text) {
    if (!text.trim()) { toast('請輸入文字'); return; }
    const r = await textToPng(text, { sizePt: +txtSize, color: txtColor, scale: 5 });
    await addSig(new Blob([r.bytes], { type: 'image/png' }), r.wPt, r.hPt, 'text');
  }

  // ── 頁面與擺放 ──
  const pageCv = h('canvas', { class: 'sg-page' });
  const stage = h('div', { class: 'sg-stage' }, pageCv);
  const pageLabel = h('span', { class: 'muted' });
  let pvW = 0, pvH = 0, vis = { w: 1, h: 1 }, renderTask = null;
  async function renderPage() {
    if (!s.doc) return;
    const page = await s.doc.getPage(s.pi + 1), vp1 = page.getViewport({ scale: 1 });
    vis = { w: vp1.width, h: vp1.height };
    const boxW = Math.max(260, (stage.parentElement?.clientWidth || 600) - 4), sc = Math.min(boxW / vp1.width, 900 / vp1.height);
    const dpr = Math.min(2, devicePixelRatio || 1), vp = page.getViewport({ scale: sc * dpr });
    pvW = vp1.width * sc; pvH = vp1.height * sc;
    pageCv.width = Math.round(vp.width); pageCv.height = Math.round(vp.height); pageCv.style.width = pvW + 'px'; pageCv.style.height = pvH + 'px';
    stage.style.width = pvW + 'px'; stage.style.height = pvH + 'px';
    if (renderTask) renderTask.cancel?.();
    renderTask = page.render({ canvasContext: pageCv.getContext('2d'), viewport: vp });
    try { await renderTask.promise; } catch { }
    pageLabel.textContent = `第 ${s.pi + 1}／${s.pages} 頁`;
    renderItems();
  }
  function place(g) {
    if (!s.doc) { toast('請先選擇 PDF'); return; }
    const fw = Math.min(0.6, g.wPt / vis.w), fh = fw * vis.w / g.ratio / vis.h;
    const k = s.items.filter(x => x.page === s.pi).length; // 一個接一個往下排，不疊在一起
    s.items.push({ id: uid++, sig: g, page: s.pi, fx: 0.5 - fw / 2 + (k % 2 ? 0.12 : -0.12) * (k ? 1 : 0), fy: Math.max(0.05, Math.min(0.9 - fh, 0.55 + (k % 4) * 0.1 - fh / 2)), fw, fh });
    s.sel = s.items.length - 1; renderItems();
    if (!place.told) { place.told = true; toast('已放到頁面上：拖曳移動，拉右下角藍點調整大小'); }
  }
  function renderItems() {
    stage.querySelectorAll('.sg-item').forEach(n => n.remove());
    s.items.forEach((it, i) => {
      if (it.page !== s.pi) return;
      const el = h('div', { class: 'sg-item' + (i === s.sel ? ' on' : ''), style: { left: it.fx * pvW + 'px', top: it.fy * pvH + 'px', width: it.fw * pvW + 'px', height: it.fh * pvH + 'px' } },
        h('img', { src: it.sig.url, alt: '', draggable: false }),
        h('button', { class: 'sg-del', title: '刪除', onpointerdown: e => e.stopPropagation(), onclick: () => { s.items.splice(i, 1); s.sel = -1; renderItems(); } }, '×'),
        h('span', { class: 'sg-rs', title: '調整大小' }));
      // 拖曳／縮放
      el.addEventListener('pointerdown', e => {
        e.preventDefault(); el.setPointerCapture(e.pointerId);
        if (s.sel !== i) { s.sel = i; stage.querySelectorAll('.sg-item').forEach(n => n.classList.remove('on')); el.classList.add('on'); updateSelBar(); }
        const rs = e.target.classList.contains('sg-rs'), sx = e.clientX, sy = e.clientY, o = { ...it };
        const mv = ev => {
          const dx = (ev.clientX - sx) / pvW, dy = (ev.clientY - sy) / pvH;
          if (rs) { it.fw = Math.max(0.03, Math.min(1, o.fw + dx)); it.fh = it.fw * vis.w / it.sig.ratio / vis.h; }
          else { it.fx = Math.max(-it.fw / 2, Math.min(1 - it.fw / 2, o.fx + dx)); it.fy = Math.max(-it.fh / 2, Math.min(1 - it.fh / 2, o.fy + dy)); }
          Object.assign(el.style, { left: it.fx * pvW + 'px', top: it.fy * pvH + 'px', width: it.fw * pvW + 'px', height: it.fh * pvH + 'px' });
        };
        const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      });
      stage.append(el);
    });
    updateSelBar(); count.textContent = s.items.length ? `目前共放了 ${s.items.length} 個簽名／文字` : '';
  }
  const selBar = h('div', { class: 'row hidden', style: { gap: '6px', flexWrap: 'wrap' } });
  function updateSelBar() {
    const it = s.items[s.sel];
    selBar.classList.toggle('hidden', !it || it.page !== s.pi);
    if (!it) return;
    selBar.innerHTML = '';
    selBar.append(h('span', { class: 'muted', style: { fontSize: '.86rem' } }, '選取的項目：'),
      h('button', { class: 'btn small', onclick: () => { for (let p = 0; p < s.pages; p++) if (p !== it.page && !s.items.some(x => x.page === p && x.sig === it.sig)) s.items.push({ ...it, id: uid++, page: p }); toast(`已複製到全部 ${s.pages} 頁`); renderItems(); } }, '複製到每一頁'),
      h('button', { class: 'btn small', onclick: () => { it.fx = 0.5 - it.fw / 2; renderItems(); } }, '水平置中'),
      h('button', { class: 'btn small', onclick: () => { s.items.splice(s.items.indexOf(it), 1); s.sel = -1; renderItems(); } }, '刪除'));
  }
  const count = h('div', { class: 'muted', style: { fontSize: '.86rem' } });
  const go = d => { const n = s.pi + d; if (n >= 0 && n < s.pages) { s.pi = n; s.sel = -1; renderPage(); } };

  // ── 匯出 ──
  async function exportPdf() {
    if (!s.items.length) { toast('還沒有放任何簽名'); return; }
    const PDFLib = await getPDFLib();
    let pdf;
    try { pdf = await PDFLib.PDFDocument.load(s.bytes, { updateMetadata: false }); }
    catch (err) { toast(/encrypt/i.test(err.message) ? '這份 PDF 有加密，無法加簽名' : '讀取失敗：' + err.message, 'err'); return; }
    const emb = new Map();
    for (const it of s.items) {
      if (!emb.has(it.sig)) emb.set(it.sig, await pdf.embedPng(it.sig.bytes));
      const page = pdf.getPage(it.page), { w, h: hh } = visualSize(page);
      const ww = it.fw * w, hh2 = it.fh * hh;
      drawVisual(PDFLib, page, emb.get(it.sig), it.fx * w, hh - (it.fy * hh) - hh2, ww, hh2);
    }
    const out = await pdf.save();
    const [base] = splitName(s.file.name);
    await saveAsFile(new Blob([out], { type: 'application/pdf' }), `${base}_已簽名.pdf`);
  }

  // ── 介面 ──
  const tools = h('div', { class: 'panel' },
    drop, fileInfo,
    h('h3', { style: { marginTop: '18px' } }, '1. 建立簽名'),
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
      h('button', { class: 'btn primary', onclick: openPad }, '✍️ 手寫簽名'),
      h('button', { class: 'btn', onclick: () => imgPick.click() }, '上傳圖片（簽名、印章、照片）'), imgPick),
    h('label', { class: 'check', style: { fontSize: '.86rem' } }, whiteOff, ' 上傳的圖片去掉白色背景（拍照的簽名、印章適用；放照片請取消勾選）'),
    h('div', { class: 'fields', style: { marginTop: '8px' } },
      field('文字（姓名、職稱、日期）', txtIn, { wide: true }),
      field('字級', select([['10', '小'], ['14', '中'], ['20', '大'], ['28', '特大']], txtSize, v => { txtSize = v; })),
      field('顏色', select([['#111111', '黑'], ['#1a3fa6', '藍'], ['#c0392b', '紅']], txtColor, v => { txtColor = v; }))),
    h('div', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => addText(txtIn.value) }, '加入文字'), h('button', { class: 'btn small', onclick: () => addText(today()) }, '加入今天日期')),
    h('h3', { style: { marginTop: '18px' } }, '2. 點簽名放到頁面上'), lib,
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '簽名只暫存在這個頁面，重新整理或關掉就會清除。'));
  const work = h('div', { class: 'panel hidden' },
    h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } },
      h('div', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => go(-1) }, '‹ 上一頁'), pageLabel, h('button', { class: 'btn small', onclick: () => go(1) }, '下一頁 ›')),
      h('button', { class: 'btn primary', onclick: exportPdf }, '下載簽好的 PDF…')),
    selBar, count,
    h('div', { class: 'sg-stagebox' }, stage));
  root.append(h('div', { class: 'layout-2' }, tools, work));
  renderLib();
  window.addEventListener('resize', () => { if (root.isConnected && s.doc) { clearTimeout(work._t); work._t = setTimeout(renderPage, 150); } });
}
