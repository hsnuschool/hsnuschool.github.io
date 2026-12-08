// 掃地分配表：匯入名單、設定掃區與人數 → 自動分配／抽籤順序／手動調整 → PDF、Word、Excel
import { h, toolHeader, field, select, numberInput, toast, saveAsFile } from '../core/ui.js';
import { parseCSV, readTableFile, parseXLSXAll } from '../core/table-import.js';
import { makeXlsx } from '../core/xlsx-write.js';
import { mm, pagesToPdf, fitFont, wrap, FONTS } from '../core/printsheet.js';
import { shuffle } from './picker.js';

const SAMPLE_AREAS = `教室（掃地、拖地）\t6
教室（擦黑板、倒垃圾）\t3
走廊\t4
樓梯\t3
廁所（男）\t3
廁所（女）\t3
外掃區（中庭）\t5
資源回收\t2`;
const WEEK = ['一', '二', '三', '四', '五'];

export function render(root, t) {
  const s = { sheets: [], si: 0, students: [], areas: [], assign: [], draw: null, title: '', term: '', checks: 5, font: 'sans', extraName: '機動／候補' };
  root.append(toolHeader(t, { extra: '匯入班級名單、設定掃區和每區人數，可以一鍵隨機分配、照座號分配，或先抽籤決定順序，再手動調整。名單只在你的裝置上處理。' }));

  // ── 名單 ──
  const stuInfo = h('small', { class: 'muted' });
  const clsSel = h('div', { class: 'row', style: { gap: '4px' } });
  const paste = h('textarea', { rows: 4, class: 'dt-paste', placeholder: '從 Excel 複製名單（含標題列：座號、姓名）貼在這裡；或一行一位，例如「1 王小明」' });
  paste.addEventListener('input', () => { clearTimeout(paste._t); paste._t = setTimeout(() => { if (paste.value.trim()) { s.sheets = [{ name: '班級', rows: tableFromText(paste.value) }]; s.si = 0; loadSheet(); } }, 300); });
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.txt', class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      s.sheets = /\.xlsx$/i.test(f.name) ? (await parseXLSXAll(await f.arrayBuffer())).filter(x => x.rows.length > 1) : [{ name: f.name.replace(/\.\w+$/, ''), rows: await readTableFile(f) }];
      if (!s.sheets.length) throw new Error('沒有找到名單');
      s.si = 0; loadSheet();
    } catch (err) { toast('匯入失敗：' + err.message, 'err'); }
  } });
  function tableFromText(txt) {
    const tb = parseCSV(txt.replace(/\r/g, '')).map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
    if (tb.length && tb[0].some(c => /座號|姓名|名字|號碼/.test(c))) return tb;
    // 沒有標題：一行一位「1 王小明」或「王小明」
    return [['座號', '姓名'], ...txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((l, i) => { const m = l.match(/^(\d+)[\s\t.、,，]*(.*)$/); return m ? [m[1], m[2].trim()] : [String(i + 1), l]; })];
  }
  function loadSheet() {
    const rows = s.sheets[s.si].rows.map(r => r.map(c => String(c ?? '').trim()));
    const head = rows[0], si = head.findIndex(c => /座號|號碼|學號/.test(c)), ni = head.findIndex(c => /姓名|名字/.test(c));
    s.students = rows.slice(1).filter(r => r.some(Boolean)).map((r, i) => ({ id: i, seat: si >= 0 ? r[si] : String(i + 1), name: ni >= 0 ? r[ni] : (r.find(Boolean) || '') }));
    if (!s.title) s.title = s.sheets.length > 1 ? s.sheets[s.si].name : '';
    titleIn.value = s.title;
    s.assign = s.areas.map(a => Array(a.n).fill(null)); s.draw = null;
    clsSel.innerHTML = '';
    if (s.sheets.length > 1) clsSel.append(h('span', { class: 'muted' }, '班級：'), ...s.sheets.map((sh, i) => h('button', { class: 'chip' + (i === s.si ? ' on' : ''), onclick: () => { s.si = i; s.title = sh.name; loadSheet(); } }, sh.name)));
    stuInfo.textContent = `${s.students.length} 位學生`;
    refresh();
    toast(`已讀入 ${s.students.length} 位學生`);
  }

  // ── 掃區 ──
  const areaTa = h('textarea', { rows: 8, oninput: () => { clearTimeout(areaTa._t); areaTa._t = setTimeout(parseAreas, 250); } }, SAMPLE_AREAS);
  function parseAreas() {
    const old = s.areas, oldA = s.assign;
    s.areas = areaTa.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(.*?)[\s\t,，:：]+(\d+)\s*(?:人)?\s*(.*)$/);
      return m ? { name: m[1].trim(), n: Math.min(40, +m[2]), note: m[3].trim() } : { name: l, n: 1, note: '' };
    });
    // 盡量保留原本的分配
    s.assign = s.areas.map(a => { const k = old.findIndex(o => o.name === a.name); const prev = k >= 0 ? oldA[k] || [] : []; return Array.from({ length: a.n }, (_, i) => prev[i] ?? null); });
    refresh();
  }

  // ── 分配 ──
  const need = () => s.areas.reduce((a, x) => a + x.n, 0);
  const assigned = () => new Set(s.assign.flat().filter(v => v != null));
  function fillFrom(order) {
    s.assign = s.areas.map(a => Array(a.n).fill(null));
    let k = 0;
    s.areas.forEach((a, i) => { for (let j = 0; j < a.n; j++) s.assign[i][j] = k < order.length ? order[k++] : null; });
    refresh();
  }
  const byRandom = () => { if (!s.students.length) return toast('請先匯入名單'); s.draw = null; fillFrom(shuffle(s.students.map(x => x.id))); toast('已隨機分配'); };
  const bySeat = () => { if (!s.students.length) return toast('請先匯入名單'); s.draw = null; fillFrom(s.students.map(x => x.id)); toast('已照座號順序分配'); };
  const doDraw = () => { if (!s.students.length) return toast('請先匯入名單'); s.draw = shuffle(s.students.map(x => x.id)); s.assign = s.areas.map(a => Array(a.n).fill(null)); refresh(); toast('已抽好順序，可以依順序分配或手動填'); };
  const byDraw = () => { if (!s.draw) return toast('請先抽籤'); fillFrom(s.draw); toast('已依抽籤順序分配'); };
  const clearAll = () => { s.assign = s.areas.map(a => Array(a.n).fill(null)); refresh(); };
  const fillRest = () => {
    if (!s.students.length) return toast('請先匯入名單');
    const used = assigned(), rest = shuffle(s.students.map(x => x.id).filter(id => !used.has(id)));
    s.assign.forEach(row => row.forEach((v, j) => { if (v == null && rest.length) row[j] = rest.shift(); }));
    refresh(); toast('空位已隨機補滿');
  };
  const label = id => { const st = s.students[id]; return st ? `${String(st.seat).padStart(2, '0')} ${st.name}` : ''; };

  // 抽籤結果
  const drawBox = h('div', {});
  function renderDraw() {
    drawBox.innerHTML = '';
    if (!s.draw) return;
    drawBox.append(h('div', { class: 'cl-draw' }, h('b', {}, '抽籤順序（第 1 位最先選掃區）'),
      h('ol', {}, s.draw.map(id => h('li', {}, label(id))))));
  }

  // 手動編輯
  const editBox = h('div', { class: 'cl-areas' });
  function renderEdit() {
    editBox.innerHTML = '';
    const where = new Map(); s.assign.forEach((row, i) => row.forEach(v => v != null && where.set(v, s.areas[i].name)));
    const order = s.draw || s.students.map(x => x.id);
    s.areas.forEach((a, i) => {
      const slots = s.assign[i].map((v, j) => {
        const sel = h('select', { class: 'cl-slot' + (v == null ? ' empty' : ''), onchange: e => {
          const id = e.target.value === '' ? null : +e.target.value;
          if (id != null) s.assign.forEach(row => row.forEach((x, k) => { if (x === id) row[k] = null; }));
          s.assign[i][j] = id; refresh();
        } }, h('option', { value: '' }, '（空）'), ...order.map(id => h('option', { value: id, selected: id === v }, label(id) + (where.has(id) && id !== v ? `（${where.get(id)}）` : ''))));
        return sel;
      });
      const filled = s.assign[i].filter(v => v != null).length;
      editBox.append(h('div', { class: 'cl-area' }, h('div', { class: 'cl-ah' }, h('b', {}, a.name), h('span', { class: filled < a.n ? 'warn-text' : 'muted' }, ` ${filled}／${a.n} 人`)), ...slots));
    });
    const used = assigned(), rest = s.students.filter(x => !used.has(x.id));
    if (s.students.length) editBox.append(h('div', { class: 'cl-area cl-rest' }, h('div', { class: 'cl-ah' }, h('b', {}, `尚未分配（${rest.length} 人）`), h('span', { class: 'muted' }, '　列印時會列在「' + s.extraName + '」')),
      h('div', { class: 'muted', style: { fontSize: '.88rem' } }, rest.length ? rest.map(x => label(x.id)).join('、') : '全部都分配好了 👍')));
  }

  // ── 摘要與預覽 ──
  const sumBox = h('div', { class: 'muted', style: { fontSize: '.9rem' } });
  function refresh() {
    const n = need(), m = s.students.length;
    sumBox.innerHTML = '';
    sumBox.append(h('b', {}, `掃區需要 ${n} 人，名單 ${m} 人`), m ? (m > n ? `，多出 ${m - n} 人會列在「${s.extraName}」` : m < n ? h('span', { class: 'warn-text' }, `，還少 ${n - m} 人（有些格子會空著，請調整人數）`) : '，剛好') : '');
    renderDraw(); renderEdit(); schedule();
  }

  // ── 版面（PDF） ──
  const PAPER = { a4p: [210, 297], a4l: [297, 210] };
  let paper = 'a4p';
  function rowsData() {
    const used = assigned(), rest = s.students.filter(x => !used.has(x.id)).map(x => x.id);
    const out = s.areas.map((a, i) => ({ name: a.name, note: a.note, n: a.n, ids: s.assign[i].filter(v => v != null) }));
    if (rest.length) out.push({ name: s.extraName, note: '', n: rest.length, ids: rest });
    return out;
  }
  function layoutPages() {
    const [pw, ph] = PAPER[paper], m = 12, F = FONTS[s.font];
    const nameW = 44, nW = 13, chkW = s.checks ? 11 : 0, peopleW = pw - m * 2 - nameW - nW - chkW * s.checks;
    const cv = document.createElement('canvas').getContext('2d');
    cv.font = `400 ${mm(4)}px ${F}`;
    const rows = rowsData().map(r => {
      // 以「一位同學」為單位換行，不把座號和名字拆開
      const lines = [''];
      r.ids.map(label).forEach((it, k, arr) => { const piece = it + (k < arr.length - 1 ? '、' : ''); const cur = lines[lines.length - 1]; if (cur && cv.measureText(cur + piece).width > mm(peopleW - 4)) lines.push(piece); else lines[lines.length - 1] = cur + piece; });
      return { ...r, lines, hMm: Math.max(13, lines.length * 6 + 5) };
    });
    const pages = []; let cur = [], y = 0; const avail = ph - m * 2 - 26 - 11;
    rows.forEach(r => { if (y + r.hMm > avail && cur.length) { pages.push(cur); cur = []; y = 0; } cur.push(r); y += r.hMm; });
    pages.push(cur);
    return { pw, ph, m, F, nameW, nW, chkW, peopleW, pages };
  }
  function drawPage(g, L, rows, pno, total) {
    const X = v => mm(v), F = L.F;
    g.fillStyle = '#fff'; g.fillRect(0, 0, X(L.pw), X(L.ph)); g.fillStyle = '#111'; g.textBaseline = 'middle';
    const title = [s.title, '掃地工作分配表'].filter(Boolean).join('　');
    g.textAlign = 'center'; fitFont(g, title, X(L.pw - L.m * 2), X(7), X(4), 700, F); g.fillText(title, X(L.pw / 2), X(L.m + 6));
    g.font = `400 ${X(3.4)}px ${F}`; g.fillStyle = '#444';
    if (s.term) g.fillText(s.term, X(L.pw / 2), X(L.m + 15));
    g.textAlign = 'right'; g.fillText(total > 1 ? `第 ${pno}／${total} 頁` : '', X(L.pw - L.m), X(L.m + 15));
    const top = L.m + 22, headH = 11;
    const xs = [L.m, L.m + L.nameW, L.m + L.nameW + L.nW, L.m + L.nameW + L.nW + L.peopleW];
    for (let k = 0; k < s.checks; k++) xs.push(xs[xs.length - 1] + L.chkW);
    const right = xs[xs.length - 1];
    g.fillStyle = '#eef2f6'; g.fillRect(X(L.m), X(top), X(right - L.m), X(headH));
    g.fillStyle = '#111'; g.textAlign = 'center';
    const heads = ['掃區', '人數', '負責同學', ...WEEK.slice(0, s.checks).map(d => '週' + d)];
    heads.forEach((t, i) => { fitFont(g, t, X(xs[i + 1] - xs[i] - 1), X(3.8), X(2.4), 700, F); g.fillText(t, X((xs[i] + xs[i + 1]) / 2), X(top + headH / 2)); });
    let y = top + headH;
    g.strokeStyle = '#333'; const line = (a, b, c, d, w = 0.25) => { g.lineWidth = X(w); g.beginPath(); g.moveTo(X(a), X(b)); g.lineTo(X(c), X(d)); g.stroke(); };
    rows.forEach((r, ri) => {
      if (ri % 2) { g.fillStyle = '#f6f8fa'; g.fillRect(X(L.m), X(y), X(right - L.m), X(r.hMm)); }
      g.fillStyle = r.name === s.extraName ? '#8a5a00' : '#111'; g.textAlign = 'left';
      g.font = `700 ${X(4.2)}px ${F}`; const nl = wrap(g, r.name, X(L.nameW - 4));
      nl.slice(0, 3).forEach((l, k) => g.fillText(l, X(L.m + 2), X(y + r.hMm / 2 + (k - (Math.min(3, nl.length) - 1) / 2) * 5)));
      if (r.note) { g.font = `400 ${X(2.8)}px ${F}`; g.fillStyle = '#666'; g.fillText(r.note, X(L.m + 2), X(y + r.hMm - 2.5)); }
      g.fillStyle = '#111'; g.textAlign = 'center'; g.font = `400 ${X(4)}px ${F}`; g.fillText(String(r.ids.length) + (r.ids.length !== r.n ? `/${r.n}` : ''), X(xs[1] + L.nW / 2), X(y + r.hMm / 2));
      g.textAlign = 'left'; g.font = `400 ${X(4)}px ${F}`;
      r.lines.forEach((l, k) => g.fillText(l, X(xs[2] + 2), X(y + r.hMm / 2 + (k - (r.lines.length - 1) / 2) * 6)));
      y += r.hMm; line(L.m, y, right, y, 0.2);
    });
    xs.forEach(x => line(x, top, x, y));
    line(L.m, top, right, top); line(L.m, top + headH, right, top + headH);
    g.lineWidth = X(0.5); g.strokeRect(X(L.m), X(top), X(right - L.m), X(y - top));
    if (s.checks) { g.font = `400 ${X(2.8)}px ${F}`; g.fillStyle = '#666'; g.textAlign = 'left'; g.fillText('週一～週五欄位可由衛生股長檢查後打勾或簽名。', X(L.m), X(y + 5)); }
  }
  function allPages() { const L = layoutPages(); return L.pages.map((rows, i) => ({ wMm: L.pw, hMm: L.ph, draw: g => drawPage(g, L, rows, i + 1, L.pages.length) })); }

  const cv = h('canvas', { class: 'ct-page' });
  let tm; function schedule() { clearTimeout(tm); tm = setTimeout(preview, 80); }
  let pi = 0; const pager = h('div', { class: 'row', style: { gap: '6px' } });
  function preview() {
    const pages = allPages(); pi = Math.min(pi, pages.length - 1);
    const p = pages[pi], W = mm(p.wMm), H = mm(p.hMm);
    const boxW = Math.max(260, (cv.parentElement?.clientWidth || 520) - 24), sc = Math.min(boxW / W, 760 / H), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(W * sc * dpr); cv.height = Math.round(H * sc * dpr); cv.style.width = Math.round(W * sc) + 'px'; cv.style.height = Math.round(H * sc) + 'px';
    const g = cv.getContext('2d'); g.setTransform(sc * dpr, 0, 0, sc * dpr, 0, 0); p.draw(g);
    pager.innerHTML = '';
    if (pages.length > 1) pager.append(h('button', { class: 'btn small', onclick: () => { if (pi > 0) { pi--; schedule(); } } }, '‹'), h('span', { class: 'muted' }, `${pi + 1} / ${pages.length}`), h('button', { class: 'btn small', onclick: () => { if (pi < pages.length - 1) { pi++; schedule(); } } }, '›'));
  }

  // ── 匯出 ──
  const base = () => (s.title ? s.title + '_' : '') + '掃地分配表';
  async function exportXlsx() {
    const rows = [['掃區', '人數', '說明', '座號', '姓名', ...WEEK.slice(0, s.checks).map(d => '週' + d)]];
    rowsData().forEach(r => (r.ids.length ? r.ids : [null]).forEach((id, k) => rows.push([k ? '' : r.name, k ? '' : r.ids.length, k ? '' : r.note, id != null ? s.students[id].seat : '', id != null ? s.students[id].name : '', ...WEEK.slice(0, s.checks).map(() => '')])));
    const sheets = [{ name: '掃地分配', rows }];
    if (s.draw) sheets.push({ name: '抽籤順序', rows: [['順序', '座號', '姓名'], ...s.draw.map((id, i) => [i + 1, s.students[id].seat, s.students[id].name])] });
    await saveAsFile(() => makeXlsx(sheets), base() + '.xlsx');
  }
  async function exportDocx() {
    const L = layoutPages(), { makeTableDocx } = await import('../core/docx-table.js');
    const cols = [{ wMm: L.nameW, head: '掃區', align: 'left' }, { wMm: L.nW, head: '人數' }, { wMm: L.peopleW, head: '負責同學', align: 'left' }, ...WEEK.slice(0, s.checks).map(d => ({ wMm: L.chkW, head: '週' + d }))];
    const pages = L.pages.map((rows, i) => ({
      title: [s.title, '掃地工作分配表'].filter(Boolean).join('　'), lines: [[s.term || ' ']], corner: L.pages.length > 1 ? `第 ${i + 1}／${L.pages.length} 頁` : '',
      cols, rows: rows.map(r => [{ t: r.name + (r.note ? `（${r.note}）` : ''), bold: true, wrap: true }, { t: String(r.ids.length) }, { t: r.ids.map(id => label(id).replace(' ', '\u00a0')).join('、'), wrap: true }]),
      rowHs: rows.map(r => r.hMm), headHMm: 11,
    }));
    toast('產生 Word 中…');
    await saveAsFile(() => makeTableDocx(pages, { wMm: L.pw, hMm: L.ph, mMm: L.m, font: s.font }), base() + '.docx');
  }

  // ── 介面 ──
  const titleIn = h('input', { type: 'text', placeholder: '例如：二年九班', oninput: e => { s.title = e.target.value; schedule(); } });
  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '1. 班級名單'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary small', onclick: () => file.click() }, '匯入 Excel／CSV'),
      h('button', { class: 'btn small', onclick: () => { paste.value = Array.from({ length: 36 }, (_, i) => `${i + 1} 同學${String(i + 1).padStart(2, '0')}`).join('\n'); s.sheets = [{ name: '範例', rows: tableFromText(paste.value) }]; s.si = 0; loadSheet(); } }, '用範例試試看'), file),
    clsSel, paste, stuInfo,
    h('h3', { style: { marginTop: '18px' } }, '2. 掃區與人數'),
    h('p', { class: 'muted', style: { fontSize: '.84rem', margin: '0 0 6px' } }, '一行一個掃區：「掃區名稱　人數　說明（選填）」，也可以從 Excel 直接貼兩欄過來。'),
    areaTa, sumBox,
    h('h3', { style: { marginTop: '18px' } }, '3. 分配'),
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
      h('button', { class: 'btn primary small', onclick: byRandom }, '🎲 隨機自動分配'),
      h('button', { class: 'btn small', onclick: bySeat }, '照座號順序分配'),
      h('button', { class: 'btn small', onclick: doDraw }, '先抽籤決定順序'),
      h('button', { class: 'btn small', onclick: byDraw }, '依抽籤順序分配'),
      h('button', { class: 'btn small', onclick: fillRest }, '空位隨機補滿'),
      h('button', { class: 'btn small', onclick: clearAll }, '全部清空（手動填）')),
    h('p', { class: 'muted', style: { fontSize: '.84rem' } }, '抽籤順序可以投影出來讓同學依序選掃區，老師再在下面的格子裡手動選人；選到已在別區的同學，會自動從原本的掃區移過來。'),
    drawBox, editBox,
    h('h3', { style: { marginTop: '18px' } }, '4. 列印'),
    h('div', { class: 'fields' },
      field('班級名稱', titleIn),
      field('學期／期間', h('input', { type: 'text', placeholder: '例如：115 學年度第二學期', oninput: e => { s.term = e.target.value; schedule(); } })),
      field('檢核欄', select([['5', '週一～週五'], ['0', '不要']], String(s.checks), v => { s.checks = +v; schedule(); })),
      field('紙張', select([['a4p', 'A4 直式'], ['a4l', 'A4 橫式']], paper, v => { paper = v; schedule(); })),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體']], s.font, v => { s.font = v; schedule(); })),
      field('沒分到的人列為', h('input', { type: 'text', value: s.extraName, oninput: e => { s.extraName = e.target.value || '機動／候補'; refresh(); } }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => saveAsFile(() => pagesToPdf(allPages()), base() + '.pdf') }, '下載 PDF…'),
      h('button', { class: 'btn', onclick: exportDocx }, '下載 Word（可編輯）…'),
      h('button', { class: 'btn', onclick: exportXlsx }, '下載 Excel…')));

  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '預覽'), pager), h('div', { class: 'ec-box' }, cv))));
  parseAreas();
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });
}
