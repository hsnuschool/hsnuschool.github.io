// 教室座位表：隨機排座位、鎖定座位、設定空位、點選交換、輸出圖片／Excel／列印
import { h, toolHeader, field, numberInput, checkbox, segmented, toast, saveAsFile } from '../core/ui.js';

import { readTableFile } from '../core/table-import.js';
import { shuffle, parseNames } from './picker.js';
import { makeCanvas, canvasToBlob, releaseCanvas } from '../core/image.js';
import { makeXlsx } from '../core/xlsx-write.js';

const KEY = 'hsnu-seating';
const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';

// seats: 長度 rows*cols，每格 { name, locked, off }；index = r*cols + c（r=0 為最前排）
export function arrange(names, seats, rows, cols, { front = [], fillFront = true } = {}) {
  const lockedNames = new Set(seats.filter(s => s.locked && s.name).map(s => s.name));
  const pool = names.filter(n => !lockedNames.has(n));
  const open = [];
  seats.forEach((s, i) => { if (!s.off && !s.locked) { s.name = ''; open.push(i); } });
  // 依前後排序：前排的座位先填；同一排內隨機
  const byRow = Array.from({ length: rows }, (_, r) => shuffle(open.filter(i => Math.floor(i / cols) === r)));
  let ordered = byRow.flat();
  if (!fillFront) ordered = shuffle(open);
  const frontSet = new Set(front.filter(n => pool.includes(n)));
  const queue = [...shuffle(pool.filter(n => frontSet.has(n))), ...shuffle(pool.filter(n => !frontSet.has(n)))];
  const placed = Math.min(queue.length, ordered.length);
  // 前排優先的人放在最前面的座位；其餘隨機
  const frontSeats = ordered.slice(0, frontSet.size), restSeats = shuffle(ordered.slice(frontSet.size, placed));
  [...frontSeats, ...restSeats].forEach((seatIdx, k) => { seats[seatIdx].name = queue[k]; });
  return { placed, overflow: queue.length - placed };
}

export function render(root, t) {
  const st = { rows: 6, cols: 7, view: 'teacher', fillFront: true, remember: false, mode: 'swap', title: '' };
  let names = [], seats = [], selected = null, front = [];
  const mkSeats = () => Array.from({ length: st.rows * st.cols }, () => ({ name: '', locked: false, off: false }));
  seats = mkSeats();
  try { const sv = JSON.parse(localStorage.getItem(KEY) || 'null'); if (sv) { Object.assign(st, sv.st); names = sv.names || []; seats = sv.seats || mkSeats(); front = sv.front || []; st.remember = true; } } catch { }
  const persist = () => { if (st.remember) try { localStorage.setItem(KEY, JSON.stringify({ st, names, seats, front })); } catch { } };

  root.append(toolHeader(t, { extra: '設定教室的直排與橫列，一鍵隨機排座位。可以鎖定特定同學的位置、把某些座位設為空位，也能點兩個座位直接交換，最後存成圖片、Excel 或直接列印。' }));

  // ── 名單 ──
  const ta = h('textarea', { rows: 9, placeholder: '一行一位，例如：\n01 王小明\n02 林小華' }, names.join('\n'));
  const cnt = h('span', { class: 'muted' }, '');
  const rangeA = numberInput(1, { min: 1, style: { width: '84px' } }), rangeB = numberInput(30, { min: 1, style: { width: '84px' } });
  const frontTa = h('textarea', { rows: 3, placeholder: '需要坐前排的同學（選填，一行一位，例如視力或身高考量）', style: { minHeight: '70px' } }, front.join('\n'));
  const updNames = () => { names = parseNames(ta.value); front = parseNames(frontTa.value); cnt.textContent = `${names.length} 人・座位 ${seats.filter(s => !s.off).length} 個`; persist(); };
  ta.addEventListener('input', updNames); frontTa.addEventListener('input', updNames);

  // ── 座位格 ──
  const gridEl = h('div', { class: 'seat-grid' });
  const deskTop = h('div', { class: 'seat-desk' }, '講　台');
  const deskBottom = h('div', { class: 'seat-desk' }, '講　台');
  const titleEl = h('div', { class: 'seat-title' });
  const chart = h('div', { class: 'seat-chart print-area' }, titleEl, deskTop, gridEl, deskBottom);
  const status = h('div', { class: 'muted', style: { fontSize: '.85rem', marginTop: '8px' } });

  function draw() {
    titleEl.textContent = st.title; titleEl.classList.toggle('hidden', !st.title);
    // 老師視角：講台在上，第一排在上方；學生視角：講台在下
    const teacher = st.view === 'teacher';
    deskTop.classList.toggle('hidden', !teacher); deskBottom.classList.toggle('hidden', teacher);
    gridEl.style.gridTemplateColumns = `repeat(${st.cols}, minmax(0, 1fr))`;
    gridEl.innerHTML = '';
    const order = [];
    for (let r = 0; r < st.rows; r++) for (let c = 0; c < st.cols; c++) {
      // 老師面對學生，左右相反；學生視角：最後一排在上
      const rr = teacher ? r : st.rows - 1 - r, cc = teacher ? st.cols - 1 - c : c;
      order.push(rr * st.cols + cc);
    }
    for (const i of order) {
      const s = seats[i];
      const r = Math.floor(i / st.cols), c = i % st.cols;
      const el = h('button', {
        type: 'button', class: 'seat' + (s.off ? ' off' : '') + (s.locked ? ' locked' : '') + (selected === i ? ' sel' : '') + (s.name ? '' : ' empty'),
        title: `第 ${c + 1} 排第 ${r + 1} 個${s.locked ? '（已鎖定）' : ''}${s.off ? '（空位）' : ''}`, draggable: !s.off ? 'true' : 'false',
        onclick: () => clickSeat(i),
      }, seatLabel(s), s.locked ? h('span', { class: 'seat-lock', 'aria-label': '已鎖定' }, '鎖') : null);
      el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(i)); });
      el.addEventListener('dragover', e => e.preventDefault());
      el.addEventListener('drop', e => { e.preventDefault(); const a = +e.dataTransfer.getData('text/plain'); swap(a, i); });
      gridEl.append(el);
    }
    const used = seats.filter(s => s.name).length, avail = seats.filter(s => !s.off).length;
    status.textContent = `${st.cols} 排 × 每排 ${st.rows} 人・可用座位 ${avail}・已排 ${used} 人` + (names.length > avail ? `・⚠ 名單 ${names.length} 人，座位不夠 ${names.length - avail} 個` : '');
    cnt.textContent = `${names.length} 人・座位 ${avail} 個`;
    persist();
  }
  // 「座號 姓名」分兩行顯示：座號小字在上、姓名在下
  function seatLabel(s) {
    if (s.off) return h('span', { class: 'seat-name' }, '空位');
    if (!s.name) return h('span', { class: 'seat-name' }, '—');
    const m = /^\d{1,3}\s*號$/.test(s.name) ? null : s.name.match(/^(\d{1,3})[\s.、_-]+(.+)$/);
    return m ? h('span', { class: 'seat-name' }, h('small', {}, m[1]), h('span', {}, m[2])) : h('span', { class: 'seat-name' }, s.name);
  }
  function swap(a, b) {
    if (a === b || seats[a].off || seats[b].off) return;
    if (seats[a].locked || seats[b].locked) return toast('鎖定的座位不能交換，請先解除鎖定', 'err');
    [seats[a].name, seats[b].name] = [seats[b].name, seats[a].name]; selected = null; draw();
  }
  function clickSeat(i) {
    const s = seats[i];
    if (st.mode === 'lock') { if (s.off) return; if (!s.name) return toast('空的座位無法鎖定', 'err'); s.locked = !s.locked; draw(); return; }
    if (st.mode === 'off') { s.off = !s.off; if (s.off) { s.name = ''; s.locked = false; } draw(); return; }
    if (s.off) return;
    if (selected == null) { selected = i; draw(); } else swap(selected, i);
  }
  function shuffleSeats() {
    updNames();
    if (!names.length) return toast('請先輸入名單', 'err');
    const r = arrange(names, seats, st.rows, st.cols, { front, fillFront: st.fillFront });
    selected = null; draw();
    toast(r.overflow ? `座位不夠，有 ${r.overflow} 位同學沒有排到` : '已隨機排好座位');
  }
  function resize() {
    const old = seats, oc = st._cols || st.cols;
    seats = mkSeats();
    old.forEach((s, i) => { const r = Math.floor(i / oc), c = i % oc; if (r < st.rows && c < st.cols) seats[r * st.cols + c] = s; });
    st._cols = st.cols; selected = null; draw();
  }
  st._cols = st.cols;

  // ── 輸出 ──
  // 輸出圖片：可選簡報 4:3、16:9 或 A4 橫向列印（皆為高解析度）
  const SIZES = { '4:3': [2400, 1800], '16:9': [2560, 1440], a4: [3508, 2480], auto: null };
  async function toImage() {
    const size = SIZES[st.imgSize || '4:3'];
    let W, H, cw, ch, gap, pad, deskH, titleH;
    if (size) {
      [W, H] = size; pad = Math.round(W * 0.035);
      titleH = st.title ? Math.round(H * 0.075) : 0; deskH = Math.round(H * 0.06);
      gap = Math.round(Math.min(W, H) * 0.012);
      const areaW = W - pad * 2, areaH = H - pad * 2 - titleH - deskH - gap * 3;
      cw = (areaW - gap * (st.cols - 1)) / st.cols; ch = Math.min((areaH - gap * (st.rows - 1)) / st.rows, cw * 0.75);
    } else {
      cw = 220; ch = 110; gap = 14; pad = 40; deskH = 70; titleH = st.title ? 80 : 0;
      W = pad * 2 + st.cols * cw + (st.cols - 1) * gap; H = pad * 2 + titleH + deskH + gap * 3 + st.rows * ch + (st.rows - 1) * gap;
    }
    const gridW = st.cols * cw + (st.cols - 1) * gap, gridH = st.rows * ch + (st.rows - 1) * gap;
    const blockH = titleH + deskH + gap * 2 + gridH;
    const top = Math.max(pad, (H - blockH) / 2), left = (W - gridW) / 2;
    const c = makeCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (titleH) { g.fillStyle = '#0f2236'; g.font = `700 ${Math.round(titleH * 0.6)}px ${FONT}`; g.fillText(st.title, W / 2, top + titleH / 2); }
    const teacher = st.view === 'teacher';
    const gridTop = top + titleH + (teacher ? deskH + gap * 2 : 0);
    const deskY = teacher ? top + titleH : gridTop + gridH + gap * 2;
    const deskW = Math.min(gridW * 0.45, W * 0.4);
    g.fillStyle = '#e9f3fc'; g.fillRect(W / 2 - deskW / 2, deskY, deskW, deskH);
    g.fillStyle = '#155f9f'; g.font = `700 ${Math.round(deskH * 0.45)}px ${FONT}`; g.fillText('講　台', W / 2, deskY + deskH / 2);
    const base = Math.min(ch * 0.34, cw * 0.2);
    for (let r = 0; r < st.rows; r++) for (let col = 0; col < st.cols; col++) {
      const rr = teacher ? r : st.rows - 1 - r, cc = teacher ? st.cols - 1 - col : col, s = seats[rr * st.cols + cc];
      const x = left + col * (cw + gap), y = gridTop + r * (ch + gap);
      g.fillStyle = s.off ? '#f2f4f6' : '#ffffff'; g.fillRect(x, y, cw, ch);
      g.strokeStyle = s.off ? '#c9d1d9' : '#0f2236'; g.lineWidth = Math.max(2, base * 0.07); g.setLineDash(s.off ? [base * 0.3, base * 0.2] : []);
      g.strokeRect(x, y, cw, ch); g.setLineDash([]);
      if (s.off) { g.fillStyle = '#9aa8b5'; g.font = `400 ${Math.round(base * 0.7)}px ${FONT}`; g.fillText('空位', x + cw / 2, y + ch / 2); continue; }
      const m = /^\d{1,3}\s*號$/.test(s.name || '') ? null : (s.name || '').match(/^(\d{1,3})[\s.、_-]+(.+)$/);
      const txt = m ? m[2] : (s.name || '');
      let fs = base; g.font = `600 ${fs}px ${FONT}`; g.fillStyle = '#0f2236';
      while (g.measureText(txt).width > cw * 0.9 && fs > 10) { fs -= 1; g.font = `600 ${fs}px ${FONT}`; }
      if (m) { g.fillText(txt, x + cw / 2, y + ch * 0.62); g.font = `500 ${Math.round(base * 0.62)}px ${FONT}`; g.fillStyle = '#5a6b7d'; g.fillText(m[1], x + cw / 2, y + ch * 0.28); }
      else g.fillText(txt, x + cw / 2, y + ch / 2);
    }
    const blob = await canvasToBlob(c, 'image/png'); releaseCanvas(c);
    await saveAsFile(blob, `${st.title || '座位表'}_${{ '4:3': '4比3', '16:9': '16比9', a4: 'A4' }[st.imgSize || '4:3'] || '原尺寸'}.png`);
  }
  async function toExcel() {
    const teacher = st.view === 'teacher', rows = [];
    const deskRow = Array(st.cols).fill(''); deskRow[Math.floor((st.cols - 1) / 2)] = '【講台】';
    if (teacher) rows.push(deskRow, []);
    for (let r = 0; r < st.rows; r++) {
      const line = [];
      for (let col = 0; col < st.cols; col++) { const rr = teacher ? r : st.rows - 1 - r, cc = teacher ? st.cols - 1 - col : col, s = seats[rr * st.cols + cc]; line.push(s.off ? '（空位）' : s.name); }
      rows.push(line);
    }
    if (!teacher) rows.push([], deskRow);
    await saveAsFile(() => makeXlsx([{ name: '座位表', rows: [[st.title || '座位表'], ...rows] }], { headerBold: true }), (st.title || '座位表') + '.xlsx');
  }

  const modeSeg = segmented([['swap', '交換座位'], ['lock', '鎖定／解除'], ['off', '設為空位／恢復']], st.mode, v => { st.mode = v; selected = null; draw(); modeTip.textContent = { swap: '點一個座位，再點另一個座位就會交換（電腦也可以直接拖曳）。', lock: '點有人的座位即可鎖定，重新隨機排時不會移動。', off: '點座位設為空位（例如走道、壞掉的桌椅），不會排人。' }[v]; });
  const modeTip = h('div', { class: 'muted', style: { fontSize: '.85rem', marginTop: '6px' } }, '點一個座位，再點另一個座位就會交換（電腦也可以直接拖曳）。');

  root.append(h('div', { class: 'layout-2 seating-layout' },
    h('div', { class: 'no-print' },
      h('div', { class: 'panel' },
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '名單'), cnt),
        h('div', { style: { marginTop: '10px' } }, ta),
        h('div', { class: 'row', style: { marginTop: '10px' } },
          h('span', { class: 'muted' }, '快速產生座號'), rangeA, h('span', {}, '到'), rangeB,
          h('button', { class: 'btn small', onclick: () => {
            const a = parseInt(rangeA.value) || 1, b = parseInt(rangeB.value) || a;
            if (Math.abs(b - a) > 143) return toast('一次最多 144 號', 'err');
            ta.value = Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String(Math.min(a, b) + i).padStart(2, '0') + '號').join('\n');
            updNames(); draw(); toast(`已產生 ${names.length} 個座號`);
          } }, '產生')),
        h('div', { class: 'row', style: { marginTop: '8px' } },
          h('label', { class: 'btn small' }, '匯入 Excel／CSV', h('input', { type: 'file', class: 'hidden', accept: '.csv,.txt,.xlsx', onchange: async e => {
            const f = e.target.files[0]; e.target.value = ''; if (!f) return;
            try { let rows = await readTableFile(f); if (rows.length && /姓名|名字|name|座號|學號/i.test(rows[0].join(''))) rows = rows.slice(1); ta.value = rows.map(r => r.filter(c => String(c).trim()).slice(0, 2).join(' ')).filter(Boolean).join('\n'); updNames(); draw(); toast(`已匯入 ${names.length} 人`); }
            catch (err) { toast(err.message, 'err'); }
          } }))),
        h('div', { style: { marginTop: '12px' } }, frontTa),
        checkbox('記住名單與座位（只存在這台裝置，公用電腦請勿勾選）', st.remember, v => { st.remember = v; if (v) persist(); else try { localStorage.removeItem(KEY); } catch { } })),
      h('div', { class: 'panel' }, h('h3', {}, '教室設定'),
        h('div', { class: 'fields' },
          field('橫向幾排（左右）', numberInput(st.cols, { min: 1, max: 12 }, v => { st.cols = Math.max(1, Math.min(12, v | 0)); resize(); })),
          field('每排幾人（前後）', numberInput(st.rows, { min: 1, max: 12 }, v => { st.rows = Math.max(1, Math.min(12, v | 0)); resize(); })),
          field('座位表標題（選填）', h('input', { type: 'text', value: st.title, placeholder: '例如：1659 座位表（115 學年上學期）', oninput: e => { st.title = e.target.value; draw(); } }), { wide: true }),
          h('div', { class: 'field wide' }, h('span', {}, '顯示方向'), segmented([['teacher', '老師視角（講台在上）'], ['student', '學生視角（講台在下）']], st.view, v => { st.view = v; draw(); }))),
        checkbox('人數少於座位時，從前排開始坐', st.fillFront, v => { st.fillFront = v; }))),
    h('div', {},
      h('div', { class: 'panel' },
        h('div', { class: 'actions no-print', style: { marginTop: 0, marginBottom: '12px' } },
          h('button', { class: 'btn primary big', onclick: shuffleSeats }, '隨機排座位'),
          h('button', { class: 'btn', onclick: () => { seats.forEach(s => { if (!s.locked) s.name = ''; }); draw(); } }, '清空（保留鎖定）')),
        h('div', { class: 'no-print' }, modeSeg, modeTip),
        h('div', { style: { marginTop: '14px' } }, chart), status,
        h('div', { class: 'actions no-print' },
          h('label', { class: 'row', style: { gap: '6px' } }, h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '圖片尺寸'),
            h('select', { style: { width: 'auto', minHeight: '44px' }, onchange: e => { st.imgSize = e.target.value; persist(); } },
              [['4:3', '簡報 4:3（2400×1800）'], ['16:9', '簡報 16:9（2560×1440）'], ['a4', 'A4 橫向列印（300 DPI）'], ['auto', '依座位自動']].map(([v, l]) => h('option', { value: v, selected: (st.imgSize || '4:3') === v }, l)))),
          h('button', { class: 'btn', onclick: toImage }, '儲存圖片…'),
          h('button', { class: 'btn', onclick: toExcel }, '儲存 Excel…'),
          h('button', { class: 'btn', onclick: () => { try { window.print(); } catch { toast('此環境不支援列印，請改用「儲存圖片」', 'err'); } } }, '列印'))))));
  updNames(); draw();
}
