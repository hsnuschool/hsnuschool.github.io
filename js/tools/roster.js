// 名條／簽到表：匯入 Excel（可多個班級分頁）→ 18 週簽到表或空白名條，可隱藏敏感欄位，輸出 PDF 與 Excel
import { h, toolHeader, field, select, numberInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { parseCSV, readTableFile, parseXLSXAll } from '../core/table-import.js';
import { makeXlsx } from '../core/xlsx-write.js';
import { makeCanvas, releaseCanvas } from '../core/image.js';
import { mm, pagesToPdf, fitFont, FONTS } from '../core/printsheet.js';

const SENSITIVE = /特殊|特教|身障|身心|障礙|原住民|原民|族別|族籍|低收|中低|清寒|弱勢|身分|身份|證號|身分證|電話|手機|地址|住址|生日|出生|家長|監護|緊急|健康|病|輔導|IEP|備註/i;
const ID_COLS = /座號|學號|姓名|名字|班級|號碼|編號|職務|幹部/;
const SAMPLE = `座號\t姓名\t身分別\t備註
1\t王小明\t\t
2\t林小華\t原住民\t
3\t陳怡君\t\t特教生
4\t張家豪\t\t
5\t李佳穎\t\t`;

export function render(root, t) {
  const s = {
    sheets: [], kind: 'sign', weeks: 18, perPageWeeks: 6, perPageRows: 25, paper: 'a4p', start: '', end: '', dateMode: 'blank', days: new Set(), skip: new Set(), extra: new Set(), title: '', course: '', teacher: '', term: '',
    blankCols: 6, blankHead: '', mtgName: '', mtgTopic: '', mtgDate: '', mtgT1: '', mtgT2: '', mtgPlace: '', mtgHost: '', mtgCols: 'sign', mtgBlank: 40, mtgStyle: 'grid', mtgAttend: '', noRemark: false, gridPer: 2, gridH: 22, gridNames: '', gridExtra: 0, gridMin: 10, roleCol: false, roles: {}, duty: false, dutyN: 2, dutyStart: 1, remarkW: 26, nameW: 24, font: 'sans', pi: 0, show: {},
  };
  if (t.id === 'meeting-sign') { s.kind = 'meeting'; s.perPageRows = 20; }
  root.append(toolHeader(t, { extra: '匯入班級名單（Excel 可多個分頁，一頁一班），產生 18 週上課簽到表、研習／會議簽到表或空白名條，自動分頁、簽名格夠大，最後留備註欄。特殊身分等欄位預設隱藏，不會印出；名單只在你的電腦上處理。' }));

  // ── 名單 ──
  const paste = h('textarea', { class: 'dt-paste', rows: 4, placeholder: '從 Excel 複製名單（第一列是標題，例如：座號、姓名）→ 在這裡貼上；多個班級請用「匯入 Excel」（一個分頁一班）' });
  paste.addEventListener('paste', () => setTimeout(() => { const tb = clean(parseCSV(paste.value.replace(/\r/g, ''))); if (tb.length > 1) { s.sheets = [{ name: s.title || '班級', rows: tb }]; paste.value = ''; afterLoad(); } }, 0));
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.txt', class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      if (/\.xlsx$/i.test(f.name)) s.sheets = (await parseXLSXAll(await f.arrayBuffer())).map(x => ({ name: x.name, rows: clean(x.rows) })).filter(x => x.rows.length > 1);
      else s.sheets = [{ name: f.name.replace(/\.\w+$/, ''), rows: clean(await readTableFile(f)) }];
      if (!s.sheets.length) throw new Error('沒有找到名單');
      afterLoad();
    } catch (err) { toast('匯入失敗：' + err.message, 'err'); }
  } });
  const clean = tb => tb.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
  const colsBox = h('div', { class: 'row', style: { gap: '4px 14px' } });
  const sheetInfo = h('small', { class: 'muted' });
  function afterLoad() {
    const head = s.sheets[0].rows[0];
    s.show = {};
    head.forEach((name, i) => { s.show[name] = ID_COLS.test(name) && !SENSITIVE.test(name) && !/班級/.test(name); });
    if (!Object.values(s.show).some(Boolean)) s.show[head[0]] = true;
    renderCols(); renderRoles(); s.pi = 0;
    const n = s.sheets.reduce((a, x) => a + x.rows.length - 1, 0), big = Math.max(...s.sheets.map(x => x.rows.length - 1));
    sheetInfo.textContent = `${s.sheets.length} 個班級（${s.sheets.map(x => x.name).join('、')}），共 ${n} 人；最多一班 ${big} 人`;
    schedule();
    toast(`已讀入 ${s.sheets.length} 個班級`);
  }
  function renderCols() {
    colsBox.innerHTML = '';
    const head = s.sheets[0]?.rows[0] || (isMtg() ? srcSheets()[0].rows[0] : []);
    head.forEach(name => {
      if (s.show[name] === undefined && !s.sheets.length) s.show[name] = !/身分證/.test(name);
      const sens = SENSITIVE.test(name);
      colsBox.append(h('label', { class: 'check' + (sens ? ' sens' : '') }, h('input', { type: 'checkbox', checked: s.show[name], onchange: e => { s.show[name] = e.target.checked; schedule(); } }), ' ' + name + (sens ? '（敏感，預設隱藏）' : '')));
    });
  }

  // 沒匯入名單時：會議用空白列，其他用範例
  function srcSheets() {
    if (s.sheets.length) return s.sheets;
    if (s.kind === 'meeting') return [{ name: '會議', rows: [['項次', '單位／處室', '職稱', '姓名', '身分證字號'], ...Array.from({ length: s.mtgBlank }, (_, i) => [String(i + 1), '', '', '', ''])] }];
    return [{ name: '範例班級', rows: parseCSV(SAMPLE) }];
  }
  const MTG = { sign: ['簽名'], sign2: ['簽到'], inout: ['簽到', '簽退'], time: ['到達時間', '簽名'] };
  const RW = () => s.noRemark ? 0 : s.remarkW;
  const isMtg = () => s.kind === 'meeting';
  // ── 版面計算 ──
  const PAPER = { a4p: [210, 297], a4l: [297, 210], a3p: [297, 420], a3l: [420, 297], b4l: [364, 257] };
  function layout() {
    const [pw, ph] = PAPER[s.paper], m = 10, headH = s.kind === 'meeting' ? mtgHeadH() : 20, colHeadH = s.kind === 'sign' && s.dateMode !== 'none' ? 13 : 10;
    const head = srcSheets()[0].rows[0];
    const idCols = head.map((n, i) => ({ n, i })).filter(c => s.show[c.n] ?? (!s.sheets.length && (ID_COLS.test(c.n) || /單位|處室|職稱/.test(c.n))));
    if (s.kind === 'sign' && s.roleCol) { const ni = idCols.findIndex(c => /姓名|名字/.test(c.n)); idCols.splice(ni < 0 ? idCols.length : ni + 1, 0, { n: '職務', i: -1 }); }
    const idW = idCols.map(c => (c.i < 0 ? 19 : /姓名|名字/.test(c.n) ? s.nameW : /座號|號碼|編號|項次/.test(c.n) ? 12 : /單位|處室/.test(c.n) ? 30 : /身分證|證號/.test(c.n) ? 34 : 20));
    const nCols = s.kind === 'sign' ? signCols().length : isMtg() ? MTG[s.mtgCols].length : s.blankCols;
    const per = Math.max(1, Math.min(s.kind === 'sign' ? s.perPageWeeks : nCols, nCols));
    const wAvail = pw - m * 2 - idW.reduce((a, b) => a + b, 0) - RW();
    let cellW = wAvail / per;
    // 研習簽到：簽名格太寬時，把多的寬度分給姓名、身分證字號等欄
    if (isMtg() && cellW > 70 && idCols.length) {
      const extra = (cellW - 70) * per, wide = idCols.map((c, i) => /姓名|名字|身分證|證號|單位|處室/.test(c.n) ? i : -1).filter(i => i >= 0);
      const tgt = wide.length ? wide : idCols.map((_, i) => i);
      tgt.forEach(i => { idW[i] += extra / tgt.length; }); cellW = 70;
    }
    const rowH = (ph - m * 2 - headH - colHeadH - 6) / s.perPageRows;
    return { pw, ph, m, headH, colHeadH, idCols, idW, nCols, per, cellW, rowH };
  }
  // ── 日期 ──
  const WD = '日一二三四五六';
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parse = v => new Date(v + 'T00:00:00');
  function classDates() {
    if (!s.start || !s.end) return [];
    const a = parse(s.start), b = parse(s.end), out = [];
    if (b < a || (b - a) / 864e5 > 400) return [];
    for (const d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) {
      const k = key(d), on = s.days.has(d.getDay()) ? !s.skip.has(k) : s.extra.has(k);
      if (on) out.push(new Date(d));
    }
    return out.slice(0, 80);
  }
  // 每欄的表頭：上面一行＋下面一行（日期）
  function signCols() {
    if (s.dateMode === 'calendar') {
      const ds = classDates(); if (!ds.length) return [{ top: '第1週', bot: '' }];
      const a = parse(s.start); a.setDate(a.getDate() - ((a.getDay() + 6) % 7)); // 起始週的星期一
      return ds.map(d => ({ top: `第${Math.floor((d - a) / 6048e5) + 1}週`, bot: `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})` }));
    }
    return Array.from({ length: s.weeks }, (_, k) => ({ top: `第${k + 1}週`, bot: s.dateMode === 'blank' ? '　月　　日' : '' }));
  }
  const blankHeads = () => { const custom = s.blankHead.split(/[,，、\s]+/).filter(Boolean); return Array.from({ length: s.blankCols }, (_, k) => custom[k] || ''); };

  // 幹部（依班級分頁，填座號或姓名）
  const ROLES = [['班長', '班長'], ['風紀股長', '風紀'], ['總務股長', '總務'], ['小老師', '小老師']];
  function roleOf(sheet, row) {
    const R0 = s.roles[sheet.name]; if (!R0) return '';
    const head = sheet.rows[0], si = head.findIndex(x => /座號|號碼/.test(x)), ni = head.findIndex(x => /姓名|名字/.test(x));
    const out = [];
    for (const [k, short] of ROLES) {
      const list = String(R0[k] || '').split(/[,，、\s]+/).filter(Boolean);
      if (list.some(v => (si >= 0 && v !== '' && Number(v) === Number(row[si]) && row[si] !== '') || (ni >= 0 && v === row[ni]))) out.push(short);
    }
    if (R0.other) for (const pair of String(R0.other).split(/[;；\n]+/)) { const [name, who] = pair.split(/[:：]/); if (name && who && who.split(/[,，、\s]+/).some(v => v && ((si >= 0 && Number(v) === Number(row[si])) || (ni >= 0 && v === row[ni])))) out.push(name.trim()); }
    return out.join('、');
  }
  const cellVal = (c, row, sheet) => c.i < 0 ? roleOf(sheet, row) : (row[c.i] || '');
  // 值日生：每一欄（每週／每次）輪 dutyN 人，從第 dutyStart 位開始依名單順序
  const isDuty = (n, idx, k) => { if (!s.duty || !n) return false; const st = ((s.dutyStart - 1 + k * s.dutyN) % n + n) % n; return ((idx - st) % n + n) % n < Math.min(s.dutyN, n); };
  function pagesFor(sheet) {
    const L = layout(), students = sheet.rows.slice(1), out = [];
    const colGroups = []; for (let c = 0; c < L.nCols; c += L.per) colGroups.push([c, Math.min(L.nCols, c + L.per)]);
    const rowGroups = []; for (let r = 0; r < Math.max(1, students.length); r += s.perPageRows) rowGroups.push([r, Math.min(students.length, r + s.perPageRows)]);
    const total = colGroups.length * rowGroups.length; let pno = 0;
    for (const cg of colGroups) for (const rg of rowGroups) { pno++; const n = pno; out.push({ wMm: L.pw, hMm: L.ph, draw: g => drawPage(g, L, sheet, students.slice(rg[0], rg[1]), cg, n, total, rg[0], students.length) }); }
    return out;
  }
  function mtgLines() {
    const BL = '＿＿＿＿＿＿＿＿';
    let dt = BL;
    if (s.mtgDate) { const d = parse(s.mtgDate); dt = `${d.getFullYear() - 1911} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日（${WD[d.getDay()]}）`; }
    const tm = (s.mtgT1 || s.mtgT2) ? `${s.mtgT1 || '＿＿'}～${s.mtgT2 || '＿＿'}` : '＿＿：＿＿～＿＿：＿＿';
    const out = [[`時間：${dt}　${tm}`], [`地點：${s.mtgPlace || BL}`]];
    if (s.mtgHost || s.mtgStyle === 'grid') out.push([`主持人：${s.mtgHost || BL}`]);
    if (s.mtgAttend || s.mtgStyle === 'grid') out.push([`出席人員：${s.mtgAttend || BL}`]);
    return out;
  }
  // 研習／會議的標題：第一行名稱，第二行主題（沒有「簽到」二字就自動加「簽到表」）
  function mtgTitles() {
    let t1 = s.mtgName.trim(), t2 = s.mtgTopic.trim();
    if (!t1 && !t2) t1 = s.mtgStyle === 'grid' ? '會議簽到表' : '研習簽到表';
    else if (!/簽到/.test(t1 + t2)) { if (t2) t2 += '　簽到表'; else t1 += '　簽到表'; }
    return [t1, t2];
  }
  const mtgHeadH = () => 8 + (mtgTitles()[1] ? 7 : 0) + mtgLines().length * 5.4 + 3;
  const pageTitle = sheet => isMtg() ? mtgTitles()[0] : [s.title || sheet.name, s.course, s.kind === 'sign' ? '簽到表' : '名條'].filter(Boolean).join('　');
  const pageSub = (SC, c0, c1) => [s.term, s.teacher ? `教師：${s.teacher}` : '', SC ? (s.dateMode === 'calendar' && SC[c0].bot ? `${SC[c0].bot.replace(/\(.\)/, '')}–${SC[c1 - 1].bot.replace(/\(.\)/, '')}` : `第 ${c0 + 1}–${c1} 週`) : ''].filter(Boolean).join('　');
  function drawPage(g, L, sheet, rows, [c0, c1], pno, total, r0 = 0, nStu = 0) {
    const F = FONTS[s.font], X = v => mm(v);
    g.fillStyle = '#fff'; g.fillRect(0, 0, X(L.pw), X(L.ph));
    g.fillStyle = '#111'; g.textBaseline = 'middle';
    // 標題
    const cls = s.title || sheet.name;
    const title = isMtg() ? mtgTitles()[0] : [cls, s.course, s.kind === 'sign' ? '簽到表' : '名條'].filter(Boolean).join('　');
    g.textAlign = 'center'; fitFont(g, title, X(L.pw - L.m * 2 - (isMtg() ? 28 : 0)), X(6.4), X(3.5), 700, F); g.fillText(title, X(L.pw / 2), X(L.m + 5));
    if (isMtg() && mtgTitles()[1]) { const t2 = mtgTitles()[1]; fitFont(g, t2, X(L.pw - L.m * 2 - 28), X(5.4), X(3.2), 700, F); g.fillText(t2, X(L.pw / 2), X(L.m + 12)); }
    g.font = `400 ${X(3.2)}px ${F}`; g.fillStyle = '#444';
    const SC = s.kind === 'sign' ? signCols() : null;
    const sub = [s.term, s.teacher ? `教師：${s.teacher}` : '', SC ? (s.dateMode === 'calendar' && SC[c0].bot ? `${SC[c0].bot.replace(/\(.\)/, '')}–${SC[c1 - 1].bot.replace(/\(.\)/, '')}` : `第 ${c0 + 1}–${c1} 週`) : ''].filter(Boolean).join('　');
    if (isMtg()) {
      const lines = mtgLines();
      g.textAlign = 'left'; g.fillStyle = '#222';
      const y0 = L.m + (mtgTitles()[1] ? 19 : 12.5);
      lines.forEach((ln, i) => { const t = ln.join('　'); fitFont(g, t, X(L.pw - L.m * 2), X(3.6), X(2.4), 400, F); g.fillText(t, X(L.m), X(y0 + i * 5.4)); });
    } else if (sub) g.fillText(sub, X(L.pw / 2), X(L.m + 12.5));
    g.textAlign = 'right'; g.fillStyle = '#444'; g.font = `400 ${X(3.2)}px ${F}`; g.fillText(`第 ${pno}／${total} 頁`, X(L.pw - L.m), X(L.m + (isMtg() ? 5 : 12.5)));
    // 表格
    const top = L.m + L.headH, xs = [L.m]; L.idW.forEach(w => xs.push(xs[xs.length - 1] + w));
    const firstCell = xs[xs.length - 1], cols = c1 - c0;
    for (let k = 0; k < cols; k++) xs.push(firstCell + L.cellW * (k + 1));
    if (!s.noRemark) xs.push(xs[xs.length - 1] + s.remarkW);
    const tableBottom = top + L.colHeadH + L.rowH * s.perPageRows;
    // 表頭
    g.fillStyle = '#eef2f6'; g.fillRect(X(L.m), X(top), X(xs[xs.length - 1] - L.m), X(L.colHeadH));
    g.fillStyle = '#111'; g.textAlign = 'center';
    const heads = [...L.idCols.map(c => c.n)];
    for (let k = c0; k < c1; k++) heads.push(SC ? SC[k].top : isMtg() ? MTG[s.mtgCols][k] : blankHeads()[k]);
    if (!s.noRemark) heads.push('備註');
    heads.forEach((txt, i) => {
      const cx = X((xs[i] + xs[i + 1]) / 2), w = X(xs[i + 1] - xs[i] - 1);
      const isWeek = s.kind === 'sign' && i >= L.idCols.length && i < L.idCols.length + (c1 - c0);
      fitFont(g, txt, w, X(3.4), X(2.2), 700, F);
      if (isWeek && s.dateMode !== 'none') { g.fillText(txt, cx, X(top + L.colHeadH * 0.33)); const bot = SC[c0 + i - L.idCols.length].bot; fitFont(g, bot, w, X(2.9), X(1.8), 400, F); g.fillStyle = s.dateMode === 'blank' ? '#888' : '#333'; g.fillText(bot, cx, X(top + L.colHeadH * 0.73)); g.fillStyle = '#111'; }
      else g.fillText(txt, cx, X(top + L.colHeadH / 2));
    });
    // 學生列
    const fs = Math.min(4.2, L.rowH * 0.5);
    for (let r = 0; r < s.perPageRows; r++) {
      const y = top + L.colHeadH + r * L.rowH, row = rows[r];
      if (r % 2 === 1) { g.fillStyle = '#f6f8fa'; g.fillRect(X(L.m), X(y), X(xs[xs.length - 1] - L.m), X(L.rowH)); }
      if (!row) continue;
      L.idCols.forEach((c, i) => { const v = cellVal(c, row, sheet); g.fillStyle = c.i < 0 ? '#1f5f99' : '#111'; g.textAlign = /姓名|名字/.test(c.n) ? 'left' : 'center'; fitFont(g, v, X(L.idW[i] - 2.5), X(c.i < 0 ? fs * 0.8 : fs), X(1.8), c.i < 0 ? 700 : 400, F); g.fillText(v, g.textAlign === 'left' ? X(xs[i] + 1.5) : X((xs[i] + xs[i + 1]) / 2), X(y + L.rowH / 2)); });
      if (s.kind === 'sign' && s.duty) for (let k = c0; k < c1; k++) if (isDuty(nStu, r0 + r, k)) {
        const x0 = xs[L.idCols.length + k - c0], ds = Math.min(2.6, L.rowH * 0.3);
        g.fillStyle = '#fff3cd'; g.fillRect(X(x0 + 0.4), X(y + 0.4), X(ds * 4.2), X(ds * 1.5));
        g.fillStyle = '#8a5a00'; g.textAlign = 'left'; g.font = `700 ${X(ds)}px ${F}`; g.fillText('值日', X(x0 + 0.8), X(y + 0.4 + ds * 0.78));
        g.strokeStyle = '#8a5a00'; g.lineWidth = X(0.2); g.strokeRect(X(x0 + 0.8 + ds * 2.3), X(y + 0.4 + ds * 0.3), X(ds * 0.95), X(ds * 0.95));
      }
    }
    // 格線
    g.strokeStyle = '#333'; g.lineWidth = X(0.25);
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(X(x1), X(y1)); g.lineTo(X(x2), X(y2)); g.stroke(); };
    xs.forEach(x => line(x, top, x, tableBottom));
    line(L.m, top, xs[xs.length - 1], top); line(L.m, top + L.colHeadH, xs[xs.length - 1], top + L.colHeadH);
    for (let r = 1; r <= s.perPageRows; r++) { g.lineWidth = X(r % 5 === 0 ? 0.35 : 0.2); line(L.m, top + L.colHeadH + r * L.rowH, xs[xs.length - 1], top + L.colHeadH + r * L.rowH); }
    g.lineWidth = X(0.5); g.strokeRect(X(L.m), X(top), X(xs[xs.length - 1] - L.m), X(tableBottom - top));
  }

  // ── 預覽 ──
  const cv = h('canvas', { class: 'ct-page' }), pvInfo = h('div', { class: 'muted', style: { fontSize: '.86rem' } });
  const pager = h('div', { class: 'row', style: { gap: '6px' } });
  let zoom = 1;
  const zoomBar = h('div', { class: 'row', style: { gap: '4px' } }, [['－', 1 / 1.5], ['＋', 1.5]].map(([l, f]) => h('button', { class: 'btn small', title: l === '＋' ? '放大' : '縮小', onclick: () => { zoom = Math.max(1, Math.min(4, zoom * f)); if (zoom < 1.01) zoom = 1; schedule(); } }, l)), h('button', { class: 'btn small', onclick: () => { zoom = zoom > 1 ? 1 : 2.5; schedule(); } }, '放大／還原'));
  cv.addEventListener('dblclick', () => { zoom = zoom > 1 ? 1 : 2.5; schedule(); });
  let tm; function schedule() { clearTimeout(tm); tm = setTimeout(preview, 60); }
  function allPages() { return isGrid() ? gridPages() : srcSheets().flatMap(sh => pagesFor(sh)); }
  // ── 會議出席（名牌格：姓名＋簽名格，一列 2～3 組） ──
  const isGrid = () => isMtg() && s.mtgStyle === 'grid';
  function gridNameList() {
    let list = [];
    if (s.sheets.length) for (const sh of s.sheets) {
      const head = sh.rows[0], ni = head.findIndex(x => /姓名|名字/.test(x)), ti = head.findIndex(x => /職稱/.test(x));
      for (const r of sh.rows.slice(1)) { const n = String(r[ni >= 0 ? ni : 0] || '').trim(); if (n) list.push(n + (ti >= 0 && r[ti] && s.show[head[ti]] !== false ? r[ti] : '')); }
    } else list = s.gridNames.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const n = Math.max(s.gridMin, list.length + Math.max(0, s.gridExtra)), full = Math.ceil(n / s.gridPer) * s.gridPer; // 預先畫好格子，最後一列補滿
    return [...list, ...Array(full - list.length).fill('')];
  }
  function gridLayout() {
    const [pw, ph] = PAPER[s.paper], m = 10, headH = mtgHeadH() + 2, P = s.gridPer;
    const pairW = (pw - m * 2) / P, nameW = Math.min(45, pairW * 0.42), signW = pairW - nameW;
    const perPage = Math.max(1, Math.floor((ph - m * 2 - headH) / s.gridH));
    return { pw, ph, m, headH, P, pairW, nameW, signW, perPage };
  }
  function gridPages() {
    const G = gridLayout(), names = gridNameList(), rows = [];
    for (let i = 0; i < Math.max(1, names.length); i += G.P) rows.push(Array.from({ length: G.P }, (_, k) => names[i + k] ?? null));
    const pages = []; for (let i = 0; i < rows.length; i += G.perPage) pages.push(rows.slice(i, i + G.perPage));
    return pages.map((rr, i) => ({ wMm: G.pw, hMm: G.ph, draw: g => drawGrid(g, G, rr, i + 1, pages.length), rows: rr, G }));
  }
  function drawMtgHeader(g, L, pno, total) {
    const F = FONTS[s.font], X = v => mm(v), [t1, t2] = mtgTitles();
    g.fillStyle = '#fff'; g.fillRect(0, 0, X(L.pw), X(L.ph)); g.fillStyle = '#111'; g.textBaseline = 'middle'; g.textAlign = 'center';
    fitFont(g, t1, X(L.pw - L.m * 2 - 28), X(6.4), X(3.5), 700, F); g.fillText(t1, X(L.pw / 2), X(L.m + 5));
    if (t2) { fitFont(g, t2, X(L.pw - L.m * 2 - 28), X(5.4), X(3.2), 700, F); g.fillText(t2, X(L.pw / 2), X(L.m + 12)); }
    g.textAlign = 'left'; g.fillStyle = '#222';
    const y0 = L.m + (t2 ? 19 : 12.5);
    mtgLines().forEach((ln, i) => { const t = ln.join('　'); fitFont(g, t, X(L.pw - L.m * 2), X(3.6), X(2.4), 400, F); g.fillText(t, X(L.m), X(y0 + i * 5.4)); });
    if (total > 1) { g.textAlign = 'right'; g.fillStyle = '#444'; g.font = `400 ${X(3.2)}px ${F}`; g.fillText(`第 ${pno}／${total} 頁`, X(L.pw - L.m), X(L.m + 5)); }
  }
  function drawGrid(g, G, rows, pno, total) {
    const F = FONTS[s.font], X = v => mm(v);
    drawMtgHeader(g, G, pno, total);
    const top = G.m + G.headH, right = G.pw - G.m;
    g.strokeStyle = '#222';
    rows.forEach((row, r) => {
      const y = top + r * s.gridH;
      row.forEach((name, k) => {
        if (name === null) return;
        const x = G.m + k * G.pairW;
        g.lineWidth = X(0.3); g.strokeRect(X(x), X(y), X(G.nameW), X(s.gridH)); g.strokeRect(X(x + G.nameW), X(y), X(G.signW), X(s.gridH));
        if (name) { g.fillStyle = '#111'; g.textAlign = 'center'; fitFont(g, name, X(G.nameW - 3), X(Math.min(4.6, s.gridH * 0.3)), X(2.4), 400, F); g.fillText(name, X(x + G.nameW / 2), X(y + s.gridH / 2)); }
      });
    });
    const used = rows.length * s.gridH;
    g.lineWidth = X(0.6); g.strokeRect(X(G.m), X(top), X(right - G.m), X(used));
  }
  function preview() {
    const L = layout(), pages = allPages();
    s.pi = Math.min(s.pi, pages.length - 1);
    const p = pages[s.pi], W = mm(p.wMm), H = mm(p.hMm);
    const boxW = Math.max(260, (cv.parentElement?.clientWidth || 520) - 24), sc = Math.min(boxW / W, 720 / H) * zoom, dpr = Math.min(2, devicePixelRatio || 1, 4200 / (W * sc));
    cv.width = Math.round(W * sc * dpr); cv.height = Math.round(H * sc * dpr); cv.style.width = Math.round(W * sc) + 'px'; cv.style.height = Math.round(H * sc) + 'px';
    const g = cv.getContext('2d'); g.setTransform(sc * dpr, 0, 0, sc * dpr, 0, 0); p.draw(g, W, H);
    pager.innerHTML = '';
    pager.append(h('button', { class: 'btn small', onclick: () => { if (s.pi > 0) { s.pi--; schedule(); } } }, '‹'), h('span', { class: 'muted', style: { fontSize: '.85rem' } }, `${s.pi + 1} / ${pages.length} 頁`), h('button', { class: 'btn small', onclick: () => { if (s.pi < pages.length - 1) { s.pi++; schedule(); } } }, '›'));
    if (isGrid()) { const G = gridLayout(), nl = gridNameList(), n = nl.length, blanks = nl.filter(x => !x).length; pvInfo.innerHTML = ''; pvInfo.append(h('b', {}, `簽名格大小：${G.signW.toFixed(1)} × ${s.gridH} mm`), `　${n} 格（空白 ${blanks} 格），共 ${pages.length} 頁`); return; }
    const warn = [];
    if (L.cellW < 15) warn.push('簽名格偏窄，建議減少「每頁週數」或改橫式／A3');
    if (L.rowH < 8) warn.push('每格高度偏低，建議減少「每頁人數」');
    if (L.cellW <= 0) warn.push('欄位太多放不下，請調整');
    pvInfo.innerHTML = '';
    pvInfo.append(h('b', {}, `簽名格大小：${L.cellW.toFixed(1)} × ${L.rowH.toFixed(1)} mm`), `　全部共 ${pages.length} 頁` + (s.sheets.length ? '' : isMtg() ? '（空白簽到表）' : '（目前是範例）'), warn.length ? h('div', { class: 'warn-text' }, '⚠ ' + warn.join('；')) : '');
  }

  // ── 設定 ──
  const kindSel = select([['sign', '上課簽到表（第 1–N 週）'], ['meeting', '研習／會議簽到表'], ['blank', '空白名條（自訂欄位）']], s.kind, v => { s.kind = v; signBox.classList.toggle('hidden', v !== 'sign'); blankBox.classList.toggle('hidden', v !== 'blank'); mtgBox.classList.toggle('hidden', v !== 'meeting'); clsTitle.classList.toggle('hidden', v === 'meeting'); s.pi = 0; if (v === 'meeting' && !rowsTouched) { s.perPageRows = 20; rowsIn.value = 20; } renderCols(); schedule(); });
  let t1In, t2In, plIn, hoIn, atIn, nmIn;
  // 範本（以美術班為例，可直接改）
  const SAMPLES = {
    meeting: { mtgName: '國立臺灣師範大學附屬高級中學美術班 ○○○ 學年度第 ○ 學期第 ○ 次班務會議', mtgTopic: '美術班教學研究會簽到表', mtgPlace: '美術班辦公室', mtgHost: 'OOO主任', mtgAttend: '美術班全體教師', gridNames: ['OOO主任', ...Array(9).fill('OOO老師')].join('\n') },
    teacher: { mtgName: '師大附中美術班教師研習簽到表', mtgTopic: '（研習主題）—OOO老師', mtgPlace: '技藝館演講廳', mtgHost: '', mtgAttend: '', gridNames: '' },
    general: { mtgName: '師大附中美術班研習簽到表', mtgTopic: '（研習主題）', mtgPlace: '', mtgHost: '', mtgAttend: '', gridNames: '' },
  };
  const isSampleOrEmpty = () => !s.mtgName || Object.values(SAMPLES).some(x => x.mtgName === s.mtgName);
  function useSample(k) {
    if (!isSampleOrEmpty()) return; // 已經自己改過就不覆蓋
    Object.assign(s, SAMPLES[k]);
    [[t1In, 'mtgName'], [t2In, 'mtgTopic'], [plIn, 'mtgPlace'], [hoIn, 'mtgHost'], [atIn, 'mtgAttend'], [nmIn, 'gridNames']].forEach(([el, f]) => { if (el) el.value = s[f]; });
  }
  const listOnly = [], gridOnly = [];
  const lo = el => (listOnly.push(el), el), go = el => (gridOnly.push(el), el);
  const styleSync = () => {
    const gm = s.mtgStyle === 'grid';
    mtgBox?.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('on', b.dataset.preset === s.mtgPreset));
    listOnly.forEach(e => e.classList.toggle('hidden', gm)); gridOnly.forEach(e => e.classList.toggle('hidden', !gm)); styleSel.value = s.mtgStyle;
    // 會議格式用「會議」字樣，研習格式用「研習」字樣
    const lab = (el, txt, ph) => { if (!el) return; const sp = el.closest('.field')?.querySelector('span'); if (sp) sp.textContent = txt; el.placeholder = ph; };
    lab(t1In, gm ? '標題第一行（會議名稱）' : '標題第一行（研習名稱）', gm ? '例如：115 學年度第 2 學期第 1 次班務會議' : '例如：師大附中美術班教師研習簽到表');
    lab(t2In, '標題第二行（選填）', gm ? '例如：藝術領域教學研究會簽到表' : '例如：宇宙寫生—臺華朗機工');
    if (t.id === 'meeting-sign') { const h1 = root.querySelector('h1'); if (h1) h1.textContent = gm ? '會議簽到表' : s.mtgPreset === 'teacher' ? '教師研習簽到表' : s.mtgPreset === 'general' ? '一般研習簽到表' : '研習簽到表'; }
  };
  const styleSel = select([['grid', '會議格式（姓名＋簽名格，一列 2～3 位）'], ['list', '研習格式（一列一人：項次、姓名、簽名…）']], s.mtgStyle, v => { s.mtgStyle = v; s.mtgPreset = v === 'grid' ? 'meeting' : s.mtgPreset === 'meeting' ? 'general' : s.mtgPreset; styleSync(); s.pi = 0; schedule(); });
  const mtgColsSel = select([['sign', '簽名'], ['sign2', '簽到'], ['inout', '簽到＋簽退'], ['time', '到達時間＋簽名']], s.mtgCols, v => { s.mtgCols = v; schedule(); });
  const noRemarkCb = h('input', { type: 'checkbox', onchange: e => { s.noRemark = e.target.checked; schedule(); } });
  const presetFns = {};
  const preset = (label, fn, key) => { if (key) presetFns[key] = fn; return h('button', { class: 'btn small', 'data-preset': key || '', onclick: () => { fn(); mtgColsSel.value = s.mtgCols; noRemarkCb.checked = s.noRemark; renderCols(); styleSync(); s.pi = 0; schedule(); } }, label); };
  const setShow = on => { for (const k of ['項次', '單位／處室', '職稱', '姓名', '身分證字號']) s.show[k] = on.includes(k); };
  const mtgBox = h('div', { class: 'hidden mtg-box' },
    h('div', { class: 'field' }, h('span', {}, '常用格式（點一下套用）'), h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
      preset('① 會議簽到表', () => { s.mtgStyle = 'grid'; useSample('meeting'); s.mtgPreset = 'meeting'; }, 'meeting'),
      preset('② 教師研習（含身分證字號）', () => { useSample('teacher'); s.mtgPreset = 'teacher'; s.mtgStyle = 'list'; setShow(['項次', '姓名', '身分證字號']); s.mtgCols = 'sign2'; s.noRemark = true; }, 'teacher'),
      preset('③ 一般研習', () => { useSample('general'); s.mtgPreset = 'general'; s.mtgStyle = 'list'; setShow(['項次', '單位／處室', '職稱', '姓名']); s.mtgCols = 'sign'; s.noRemark = false; }, 'general'))),
    h('div', { class: 'fields' }, field('版型', styleSel, { wide: true })),
    h('div', { class: 'fields' },
      field('標題第一行（研習／會議名稱）', t1In = h('input', { type: 'text', placeholder: '例如：師大附中美術班教師研習簽到表', oninput: e => { s.mtgName = e.target.value; schedule(); } }), { wide: true }),
      field('標題第二行（主題，選填）', t2In = h('input', { type: 'text', placeholder: '例如：宇宙寫生—臺華朗機工', oninput: e => { s.mtgTopic = e.target.value; schedule(); } }), { wide: true }),
      field('日期', h('input', { type: 'date', oninput: e => { s.mtgDate = e.target.value; schedule(); } })),
      field('地點', plIn = h('input', { type: 'text', placeholder: '例如：圖書館 4F 視聽室', oninput: e => { s.mtgPlace = e.target.value; schedule(); } })),
      field('開始時間', h('input', { type: 'time', oninput: e => { s.mtgT1 = e.target.value; schedule(); } })),
      field('結束時間', h('input', { type: 'time', oninput: e => { s.mtgT2 = e.target.value; schedule(); } })),
      field('主持人／講師（選填）', hoIn = h('input', { type: 'text', oninput: e => { s.mtgHost = e.target.value; schedule(); } })),
      field('出席人員（選填）', atIn = h('input', { type: 'text', placeholder: '例如：美術班全體教師', oninput: e => { s.mtgAttend = e.target.value; schedule(); } })),
      lo(field('簽名欄', mtgColsSel)),
      lo(field('空白列數（沒匯入名單時）', numberInput(s.mtgBlank, { min: 5, max: 2000 }, v => { if (v >= 5) { s.mtgBlank = v; schedule(); } })))),
    lo(h('label', { class: 'check' }, noRemarkCb, ' 不要備註欄')),
    go(h('div', { class: 'hidden' },
      h('div', { class: 'field' }, h('span', {}, '出席名單（選填，一行一位，可含職稱，例如「陳翰平主任」；不填就印空白格子，現場寫名字）'),
        nmIn = h('textarea', { rows: 6, placeholder: 'OOO主任\nOOO老師\nOOO老師', oninput: e => { s.gridNames = e.target.value; schedule(); } })),
      h('div', { class: 'fields' },
        field('每列幾位', select([['2', '2 位'], ['3', '3 位'], ['1', '1 位']], String(s.gridPer), v => { s.gridPer = +v; schedule(); })),
        field('格子高度（mm）', numberInput(s.gridH, { min: 10, max: 60 }, v => { if (v >= 10) { s.gridH = v; schedule(); } })),
        field('預先畫好幾格（至少）', numberInput(s.gridMin, { min: 1, max: 120 }, v => { if (v >= 1) { s.gridMin = v; schedule(); } })),
        field('名單之外再多留空白格', numberInput(s.gridExtra, { min: 0, max: 60 }, v => { if (v >= 0) { s.gridExtra = v; schedule(); } }))))),
    lo(h('p', { class: 'muted', style: { fontSize: '.82rem', margin: '4px 0 0' } }, '可以匯入與會名單（單位、職稱、姓名…，人數不限），或不匯入直接印空白簽到表。要印哪些欄位（項次、職稱、身分證字號…）在上面「要印出的欄位」勾選。一頁放不下會自動接到下一頁。')),
    h('button', { class: 'btn small', onclick: () => { s.sheets = []; s.show = {}; renderCols(); renderRoles(); sheetInfo.textContent = ''; schedule(); } }, '清除名單（改印空白）'));
  const weeksF = field('週數', numberInput(s.weeks, { min: 1, max: 40 }, v => { if (v > 0) { s.weeks = v; schedule(); } }));
  const signBox = h('div', {}, h('div', { class: 'fields' },
    field('日期', select([['blank', '留空白讓老師手寫日期'], ['calendar', '用月曆選上課日期'], ['none', '不要日期']], s.dateMode, v => { s.dateMode = v; weeksF.classList.toggle('hidden', v === 'calendar'); calBox.classList.toggle('hidden', v !== 'calendar'); renderCal(); schedule(); })),
    weeksF,
    field('每頁欄數（週數）', numberInput(s.perPageWeeks, { min: 1, max: 40 }, v => { if (v > 0) { s.perPageWeeks = v; schedule(); } }))));
  // 月曆
  const calInfo = h('div', { class: 'muted', style: { fontSize: '.86rem', margin: '6px 0' } }), calGrid = h('div', { class: 'ro-cal' });
  const dayBtns = h('div', { class: 'row', style: { gap: '4px' } }, [1, 2, 3, 4, 5, 6, 0].map(d => h('button', { class: 'chip', 'data-d': d, onclick: () => { s.days.has(d) ? s.days.delete(d) : s.days.add(d); renderCal(); schedule(); } }, '週' + WD[d])));
  const calBox = h('div', { class: 'hidden', style: { marginTop: '8px' } },
    h('div', { class: 'fields' },
      field('開始日期', h('input', { type: 'date', oninput: e => { s.start = e.target.value; renderCal(); schedule(); } })),
      field('結束日期', h('input', { type: 'date', oninput: e => { s.end = e.target.value; renderCal(); schedule(); } }))),
    h('div', { class: 'field' }, h('span', {}, '每週上課日（可複選）'), dayBtns),
    calInfo, calGrid);
  signBox.append(calBox);
  // 幹部與值日生
  const roleEd = h('div', {});
  function renderRoles() {
    roleEd.innerHTML = '';
    if (!s.roleCol) return;
    const shs = srcSheets();
    roleEd.append(h('p', { class: 'muted', style: { fontSize: '.82rem', margin: '4px 0' } }, '填座號（或姓名），多人用逗號分開，例如小老師「8, 21」。「其他職務」寫法：衛生股長:12；學藝股長:30'));
    shs.forEach(sh => {
      const R0 = s.roles[sh.name] || (s.roles[sh.name] = {});
      roleEd.append(h('div', { class: 'fields', style: { marginBottom: '6px' } },
        shs.length > 1 ? h('div', { class: 'field', style: { gridColumn: '1 / -1' } }, h('b', {}, sh.name)) : '',
        ...ROLES.map(([k]) => field(k, h('input', { type: 'text', value: R0[k] || '', placeholder: '座號', oninput: e => { R0[k] = e.target.value; schedule(); } }))),
        field('其他職務', h('input', { type: 'text', value: R0.other || '', placeholder: '衛生股長:12；學藝股長:30', oninput: e => { R0.other = e.target.value; schedule(); } }), { wide: true })));
    });
  }
  const dutyF = h('div', { class: 'fields hidden' },
    field('每次幾位值日生', numberInput(s.dutyN, { min: 1, max: 10 }, v => { if (v > 0) { s.dutyN = v; schedule(); } })),
    field('從名單第幾位開始', numberInput(s.dutyStart, { min: 1, max: 99 }, v => { if (v > 0) { s.dutyStart = v; schedule(); } })));
  signBox.append(h('h4', { style: { margin: '16px 0 6px' } }, '幹部與值日生'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: e => { s.roleCol = e.target.checked; renderRoles(); schedule(); } }), ' 加上「職務」欄（班長、風紀股長、總務股長、小老師…）'), roleEd,
    h('label', { class: 'check', style: { display: 'block', marginTop: '6px' } }, h('input', { type: 'checkbox', onchange: e => { s.duty = e.target.checked; dutyF.classList.toggle('hidden', !e.target.checked); schedule(); } }), ' 排值日生（依名單順序輪流，簽名格左上角印「值日 □」可打勾檢核）'), dutyF);
  function renderCal() {
    dayBtns.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', s.days.has(+b.dataset.d)));
    calGrid.innerHTML = '';
    if (s.dateMode !== 'calendar') return;
    if (!s.start || !s.end || !s.days.size) { calInfo.textContent = '選好開始、結束日期和每週上課日，下面會出現月曆。'; if (!s.start || !s.end) return; }
    const a = parse(s.start), b = parse(s.end);
    if (b < a) { calInfo.textContent = '結束日期要在開始日期之後'; return; }
    if ((b - a) / 864e5 > 400) { calInfo.textContent = '期間太長（最多約一年）'; return; }
    if (s.days.size) { calInfo.innerHTML = ''; calInfo.append(h('b', {}, `共 ${classDates().length} 次上課`), '　點藍色日期可「跳過」（段考、放假、校外教學），再點一次恢復；點其他日子可加一次補課（綠色）。'); }
    for (let m = new Date(a.getFullYear(), a.getMonth(), 1); m <= b; m.setMonth(m.getMonth() + 1)) {
      const grid = h('div', { class: 'ro-days' }, [...'一二三四五六日'].map(x => h('i', {}, x)));
      const first = new Date(m), pad = (first.getDay() + 6) % 7;
      for (let i = 0; i < pad; i++) grid.append(h('span', {}));
      for (const d = new Date(first); d.getMonth() === first.getMonth(); d.setDate(d.getDate() + 1)) {
        const k = key(d), inRange = d >= a && d <= b, cls = s.days.has(d.getDay());
        const st = !inRange ? 'out' : cls ? (s.skip.has(k) ? 'ro-skip' : 'on') : (s.extra.has(k) ? 'extra' : '');
        const btn = h('button', { class: 'ro-d ' + st, title: st === 'ro-skip' ? '已跳過' : st === 'extra' ? '補課' : '', onclick: () => {
          if (cls) s.skip.has(k) ? s.skip.delete(k) : s.skip.add(k); else s.extra.has(k) ? s.extra.delete(k) : s.extra.add(k);
          renderCal(); schedule();
        } }, String(d.getDate()));
        if (!inRange) btn.disabled = true;
        grid.append(btn);
      }
      calGrid.append(h('div', { class: 'ro-mon' }, h('div', { class: 'ro-mt' }, `${m.getFullYear()} 年 ${m.getMonth() + 1} 月`), grid));
    }
  }
  const blankBox = h('div', { class: 'fields hidden' },
    field('欄位數', numberInput(s.blankCols, { min: 1, max: 30 }, v => { if (v > 0) { s.blankCols = v; schedule(); } })),
    field('欄位標題（選填，用逗號分開）', h('input', { type: 'text', placeholder: '例如：作業1, 作業2, 小考, 報告', oninput: e => { s.blankHead = e.target.value; schedule(); } }), { wide: true }));
  let h3Paper, paperRow, sampleRow;
  let clsTitle, hNames, hTable, kindRow, hTitle, titleFields;
  let rowsTouched = false;
  const rowsIn = numberInput(s.perPageRows, { min: 5, max: 60 }, v => { if (v >= 5) { rowsTouched = true; s.perPageRows = v; schedule(); } });
  const settings = h('div', { class: 'panel' },
    hNames = h('h3', { style: { marginTop: 0 } }, '1. 班級名單'),
    sampleRow = h('div', { class: 'row' }, h('button', { class: 'btn primary small', onclick: () => file.click() }, '匯入 Excel（可多個分頁）'), h('button', { class: 'btn small', onclick: () => { s.sheets = [{ name: '範例班級', rows: parseCSV(SAMPLE) }]; afterLoad(); } }, '用範例試試看'), file),
    paste, sheetInfo,
    h('div', { class: 'field', style: { marginTop: '10px' } }, h('span', {}, '要印出的欄位（敏感資料請不要勾）'), colsBox),
    hTable = h('h3', { style: { marginTop: '18px' } }, '2. 表格'),
    kindRow = h('div', { class: 'fields' }, field('種類', kindSel)), signBox, mtgBox, blankBox,
    h3Paper = h('h3', { class: 'hidden', style: { marginTop: '18px' } }, ''),
    paperRow = h('div', { class: 'fields' },
      field('紙張', select([['a4p', 'A4 直式'], ['a4l', 'A4 橫式'], ['b4l', 'B4 橫式'], ['a3l', 'A3 橫式'], ['a3p', 'A3 直式']], s.paper, v => { s.paper = v; schedule(); })),
      field('每頁列數', rowsIn),
      field('姓名欄寬（mm）', numberInput(s.nameW, { min: 14, max: 50 }, v => { if (v > 0) { s.nameW = v; schedule(); } })),
      field('備註欄寬（mm）', numberInput(s.remarkW, { min: 10, max: 80 }, v => { if (v > 0) { s.remarkW = v; schedule(); } })),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體']], s.font, v => { s.font = v; schedule(); }))),
    hTitle = h('h3', { style: { marginTop: '18px' } }, '3. 標題'),
    titleFields = h('div', { class: 'fields' },
      clsTitle = field('班級名稱（空白＝用分頁名稱）', h('input', { type: 'text', placeholder: '例如：二年九班', oninput: e => { s.title = e.target.value; schedule(); } })),
      field('課程', h('input', { type: 'text', placeholder: '例如：美術', oninput: e => { s.course = e.target.value; schedule(); } })),
      field('學期', h('input', { type: 'text', placeholder: '例如：115 學年度第一學期', oninput: e => { s.term = e.target.value; schedule(); } })),
      field('教師', h('input', { type: 'text', oninput: e => { s.teacher = e.target.value; schedule(); } }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: async () => { if (!s.sheets.length && !isMtg()) { toast('請先匯入名單'); return; } toast('產生中…'); await saveAsFile(() => pagesToPdf(allPages()), (isMtg() ? mtgFile() : s.kind === 'sign' ? '簽到表' : '名條') + '.pdf'); } }, '下載 PDF…'),
      h('button', { class: 'btn', onclick: exportDocx }, '下載 Word（可編輯）…'), h('button', { class: 'btn', onclick: exportXlsx }, '下載 Excel…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '建議：一班 50 人時，A4 直式「每頁 25 人、每頁 6 週」簽名格約 21 × 10 mm；A3 橫式「每頁 25 人、每頁 18 週」約 18 × 10 mm。列印請選「實際大小」。'));

  async function exportDocx() {
    if (!s.sheets.length && !isMtg()) { toast('請先匯入名單'); return; }
    if (isGrid()) {
      const gp = gridPages(), G = gp[0].G, [t1, t2] = mtgTitles();
      const cols = Array.from({ length: G.P }, () => [{ wMm: G.nameW, head: '' }, { wMm: G.signW, head: '' }]).flat();
      const pages = gp.map((p, i) => ({ title: t1, subtitle: t2, lines: mtgLines(), corner: gp.length > 1 ? `第 ${i + 1}／${gp.length} 頁` : '', cols, noHead: true, plain: true,
        rows: p.rows.map(row => row.flatMap(n => [{ t: n || '' }, {}])), rowHMm: s.gridH, headHMm: 8 }));
      const { makeTableDocx } = await import('../core/docx-table.js');
      await saveAsFile(() => makeTableDocx(pages, { wMm: G.pw, hMm: G.ph, mMm: G.m, font: s.font }), mtgFile() + '.docx'); return;
    }
    const L = layout(), SC = s.kind === 'sign' ? signCols() : null, pages = [];
    for (const sh of srcSheets()) {
      const stu = sh.rows.slice(1), nStu = stu.length;
      const cgs = []; for (let c = 0; c < L.nCols; c += L.per) cgs.push([c, Math.min(L.nCols, c + L.per)]);
      const rgs = []; for (let r = 0; r < Math.max(1, nStu); r += s.perPageRows) rgs.push(r);
      const total = cgs.length * rgs.length; let pno = 0;
      for (const [c0, c1] of cgs) for (const r0 of rgs) {
        pno++;
        const cols = [...L.idCols.map((c, i) => ({ wMm: L.idW[i], head: c.n, align: /姓名|名字/.test(c.n) ? 'left' : 'center' }))];
        for (let k = c0; k < c1; k++) cols.push({ wMm: L.cellW, head: SC ? SC[k].top : isMtg() ? MTG[s.mtgCols][k] : blankHeads()[k], sub: SC && s.dateMode !== 'none' ? SC[k].bot : '' });
        if (!s.noRemark) cols.push({ wMm: s.remarkW, head: '備註' });
        const rows = [];
        for (let r = 0; r < s.perPageRows; r++) {
          const row = stu[r0 + r];
          if (!row) { rows.push([]); continue; }
          rows.push([...L.idCols.map(c => ({ t: cellVal(c, row, sh), bold: c.i < 0, color: c.i < 0 ? '1F5F99' : null, small: c.i < 0 })),
            ...Array.from({ length: c1 - c0 }, (_, j) => s.kind === 'sign' && isDuty(nStu, r0 + r, c0 + j) ? { mark: '值日 □' } : {}), ...(s.noRemark ? [] : [{}])]);
        }
        const lines = isMtg() ? mtgLines() : [[pageSub(SC, c0, c1) || ' ']];
        pages.push({ title: pageTitle(sh), subtitle: isMtg() ? mtgTitles()[1] : '', lines, corner: `第 ${pno}／${total} 頁`, cols, rows, rowHMm: L.rowH * 0.97, headHMm: L.colHeadH });
      }
    }
    toast('產生 Word 中…');
    const { makeTableDocx } = await import('../core/docx-table.js');
    await saveAsFile(() => makeTableDocx(pages, { wMm: L.pw, hMm: L.ph, mMm: L.m, font: s.font }), fileBase() + '.docx');
  }
  const mtgFile = () => mtgTitles().filter(Boolean).join('_').replace(/[\s/\\:*?"<>|]+/g, '').slice(0, 60) || (s.mtgStyle === 'grid' ? '會議簽到表' : '研習簽到表');
  const fileBase = () => isMtg() ? mtgFile() : s.kind === 'sign' ? '簽到表' : '名條';
  async function exportXlsx() {
    if (!s.sheets.length && !isMtg()) { toast('請先匯入名單'); return; }
    if (isGrid()) { const P = s.gridPer, names = gridNameList(), rows = [Array.from({ length: P }, () => ['姓名', '簽名']).flat()]; for (let i = 0; i < names.length; i += P) rows.push(Array.from({ length: P }, (_, k) => [names[i + k] ?? '', '']).flat()); await saveAsFile(() => makeXlsx([{ name: '簽到', rows }]), mtgFile() + '.xlsx'); return; }
    const L = layout();
    const sheets = srcSheets().map(sh => {
      const idCols = L.idCols, cols = s.kind === 'sign' ? signCols().map(c => c.top + (s.dateMode === 'calendar' && c.bot ? ' ' + c.bot : '')) : isMtg() ? MTG[s.mtgCols] : blankHeads().map((x, k) => x || `欄${k + 1}`);
      return { name: (s.title || sh.name).slice(0, 31), rows: [[...idCols.map(c => c.n), ...cols, ...(s.noRemark ? [] : ['備註'])], ...sh.rows.slice(1).map((r, ri, all) => [...idCols.map(c => cellVal(c, r, sh)), ...cols.map((_, k) => s.kind === 'sign' && isDuty(all.length, ri, k) ? '值日 □' : ''), ...(s.noRemark ? [] : [''])])] };
    });
    await saveAsFile(() => makeXlsx(sheets), (isMtg() ? mtgFile() : s.kind === 'sign' ? '簽到表' : '名條') + '.xlsx');
  }

  if (s.kind === 'meeting') { signBox.classList.add('hidden'); mtgBox.classList.remove('hidden'); clsTitle.classList.add('hidden'); renderCols(); }
  styleSync();
  // 會議／研習簽到表專用入口：格式與標題放最上面，名單改為選填，班級標題區塊不需要
  if (t.id === 'meeting-sign') {
    kindRow.classList.add('hidden'); hTitle.classList.add('hidden'); titleFields.classList.add('hidden');
    hNames.textContent = '2. 與會名單（選填：可匯入 Excel 或貼上）'; hNames.style.marginTop = '22px';
    hTable.textContent = '1. 格式與標題'; hTable.style.marginTop = '0';
    settings.prepend(hTable, mtgBox);
    h3Paper.textContent = '3. 紙張與欄寬'; h3Paper.classList.remove('hidden');
    sampleRow.querySelectorAll('button')[1]?.classList.add('hidden');
    paste.placeholder = '從 Excel 複製與會名單貼在這裡（第一列是標題，例如：姓名、職稱、單位）；不填就印空白簽到表';
    const desc = root.querySelector('.tool-head p, header p, h1 + p'); if (desc) desc.textContent = '會議簽到表、教師研習簽到表（含身分證字號）、一般研習簽到表。先用美術班範本填好，直接修改標題、時間、地點即可；可匯入或貼上與會名單，人數不限自動分頁。PDF、Word、Excel 都能下載，資料只在你的裝置上處理。';
  }
  // 網址可指定格式：#tool-meeting-sign?f=meeting／teacher／general；預設是會議簽到表（美術班範本）
  if (isMtg()) { const f = (location.hash.match(/[?&]f=(\w+)/) || [])[1]; settings.querySelector(`[data-preset="${presetFns[f] ? f : 'meeting'}"]`)?.click(); }
  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '預覽'), zoomBar, pager), h('div', { class: 'ec-box ro-zoom' }, cv), pvInfo)));
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });
  schedule();
}
