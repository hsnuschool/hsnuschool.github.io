// PDF 頁面整理：縮圖預覽、拖曳排序、旋轉、刪除
import { h, toolHeader, toast, saveAsFile, splitName } from '../core/ui.js';
import { getPDFLib } from '../core/loader.js';
import { loadPdf } from './pdf-merge.js';
import { openPdfjs } from './pdf-to-image.js';
import { makeCanvas } from '../core/image.js';

export function render(root, t) {
  root.append(toolHeader(t, { extra: '看著每一頁的縮圖，拖曳調整順序、旋轉方向或刪除不要的頁面，再存成新的 PDF。原有文字與連結都會保留。' }));
  let file = null, pages = []; // { index, rot, del, thumb }
  const grid = h('div', { class: 'page-grid' });
  const status = h('div', { class: 'muted', style: { fontSize: '.88rem' } });
  const toolbar = h('div', { class: 'tool-bar hidden' },
    h('button', { class: 'btn small', onclick: () => { pages.forEach(p => { p.rot = (p.rot + 90) % 360; }); draw(); } }, '全部右轉'),
    h('button', { class: 'btn small', onclick: () => { pages.reverse(); draw(); } }, '反轉順序'),
    h('button', { class: 'btn small', onclick: () => { pages.forEach(p => { p.del = false; p.rot = 0; }); pages.sort((a, b) => a.index - b.index); draw(); } }, '還原'),
    h('span', { style: { flex: 1 } }), status);
  const saveBtn = h('button', { class: 'btn primary big hidden', onclick: save }, '儲存整理後的 PDF…');

  let dragFrom = null;
  function draw() {
    grid.innerHTML = '';
    pages.forEach((p, i) => {
      const img = h('div', { class: 'page-thumb' }, p.thumb ? h('img', { src: p.thumb, alt: `第 ${p.index + 1} 頁`, style: { transform: `rotate(${p.rot}deg)` } }) : '載入中');
      const card = h('div', { class: 'page-card' + (p.del ? ' del' : ''), draggable: 'true' },
        img,
        h('div', { class: 'page-meta' }, h('b', {}, `${i + 1}`), h('span', { class: 'muted' }, p.index !== i ? `原第 ${p.index + 1} 頁` : '')),
        h('div', { class: 'page-ops' },
          h('button', { class: 'btn small', title: '往前', 'aria-label': '往前移', onclick: () => move(i, -1) }, '←'),
          h('button', { class: 'btn small', title: '右轉 90°', 'aria-label': '右轉', onclick: () => { p.rot = (p.rot + 90) % 360; draw(); } }, '↻'),
          h('button', { class: 'btn small' + (p.del ? '' : ' danger'), title: p.del ? '還原' : '刪除', onclick: () => { p.del = !p.del; draw(); } }, p.del ? '還原' : '刪除'),
          h('button', { class: 'btn small', title: '往後', 'aria-label': '往後移', onclick: () => move(i, 1) }, '→')));
      card.addEventListener('dragstart', e => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('over'); });
      card.addEventListener('dragleave', () => card.classList.remove('over'));
      card.addEventListener('drop', e => { e.preventDefault(); if (dragFrom == null || dragFrom === i) return; const [m] = pages.splice(dragFrom, 1); pages.splice(i, 0, m); dragFrom = null; draw(); });
      grid.append(card);
    });
    const kept = pages.filter(p => !p.del).length;
    status.textContent = `共 ${pages.length} 頁，輸出 ${kept} 頁` + (pages.length - kept ? `（刪除 ${pages.length - kept} 頁）` : '');
  }
  function move(i, d) { const j = i + d; if (j < 0 || j >= pages.length) return; [pages[i], pages[j]] = [pages[j], pages[i]]; draw(); }

  async function load(f) {
    file = f; pages = []; grid.innerHTML = ''; status.textContent = '讀取中…';
    toolbar.classList.remove('hidden'); saveBtn.classList.remove('hidden');
    let doc;
    try { doc = await openPdfjs(f); } catch (e) { toast(e.message, 'err'); return; }
    try {
      pages = Array.from({ length: doc.numPages }, (_, i) => ({ index: i, rot: 0, del: false, thumb: null }));
      draw();
      for (let i = 0; i < doc.numPages; i++) {
        if (file !== f) return;
        const page = await doc.getPage(i + 1);
        const vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: 180 / Math.max(vp0.width, vp0.height) });
        const c = makeCanvas(vp.width, vp.height), g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp, canvas: c }).promise;
        const p = pages.find(x => x.index === i); if (p) p.thumb = c.toDataURL('image/jpeg', 0.7);
        page.cleanup();
        if (i % 4 === 3 || i === doc.numPages - 1) draw();
      }
    } finally { doc.close(); }
  }

  async function save() {
    const keep = pages.filter(p => !p.del);
    if (!keep.length) return toast('至少要保留一頁', 'err');
    saveBtn.disabled = true; saveBtn.textContent = '產生中…';
    try {
      const PDFLib = await getPDFLib();
      const src = await loadPdf(PDFLib, file);
      const out = await PDFLib.PDFDocument.create();
      const copied = await out.copyPages(src, keep.map(p => p.index));
      copied.forEach((pg, k) => {
        const add = keep[k].rot;
        if (add) pg.setRotation(PDFLib.degrees((pg.getRotation().angle + add) % 360));
        out.addPage(pg);
      });
      const bytes = await out.save({ useObjectStreams: true });
      await saveAsFile(new Blob([bytes], { type: 'application/pdf' }), `${splitName(file.name)[0]}_整理.pdf`);
    } catch (e) { toast(e.message, 'err'); }
    saveBtn.disabled = false; saveBtn.textContent = '儲存整理後的 PDF…';
  }

  const pick = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'hidden', onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) load(f); } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇一份 PDF'), h('small', {}, '也可以把檔案拖曳到這裡'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = [...e.dataTransfer.files].find(x => /\.pdf$/i.test(x.name)); if (f) load(f); });
  root.append(h('div', { class: 'panel' }, drop,
    h('div', { style: { marginTop: '14px' } }, toolbar),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '電腦可直接拖曳縮圖排序；手機請用 ← → 按鈕移動。'),
    grid, h('div', { class: 'actions' }, saveBtn)));
}
