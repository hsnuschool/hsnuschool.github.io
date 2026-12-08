// 成績小幫手：貼上或匯入 Excel 成績 → 加權平均、排名、等第、統計、分布圖 → 匯出 Excel（本機處理）
import { h, toolHeader, field, select, numberInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { parseCSV, readTableFile, parseXLSXAll } from '../core/table-import.js';
import { num, calcGrades } from '../core/grades-calc.js';
import { makeXlsx } from '../core/xlsx-write.js';
import { canvasToBlob } from '../core/image.js';

const SCHEMES = {
  abcde: { label: 'A／B／C／D／E', cuts: [[90, 'A'], [80, 'B'], [70, 'C'], [60, 'D'], [0, 'E']] },
  cn: { label: '優／甲／乙／丙／丁', cuts: [[90, '優'], [80, '甲'], [70, '乙'], [60, '丙'], [0, '丁']] },
  plus: { label: 'A+／A／A-／B+…', cuts: [[95, 'A+'], [87, 'A'], [80, 'A-'], [77, 'B+'], [73, 'B'], [70, 'B-'], [67, 'C+'], [63, 'C'], [60, 'C-'], [0, 'F']] },
  pass: { label: '及格／不及格', cuts: [[60, '及格'], [0, '不及格']] },
};
const SAMPLE = `座號\t姓名\t作業1\t作業2\t作業3\t作業4\t作業5\t期中考\t期末考
1\t王小明\t88\t92\t\t85\t90\t76\t82
2\t林小華\t92\t95\t90\t60\t94\t85\t88
3\t陳怡君\t75\t70\t68\t80\t\t58\t66
4\t張家豪\t60\t\t55\t\t70\t45\t
5\t李佳穎\t95\t98\t92\t96\t90\t91\t94
6\t黃冠宇\t70\t72\t65\t40\t75\t66\t72
7\t吳欣怡\t83\t85\t88\t79\t90\t79\t81
8\t蔡承恩\t55\t60\t\t50\t62\t40\t52`;

function stats(arr) {
  const a = arr.filter(v => v != null && isFinite(v)).sort((x, y) => x - y), n = a.length;
  if (!n) return { n: 0 };
  const mean = a.reduce((s, v) => s + v, 0) / n, sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  const median = n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  return { n, mean, sd, median, max: a[n - 1], min: a[0] };
}

export function render(root, t) {
  const s = { head: [], rows: [], cols: [], groups: { A: { name: '平時成績', w: 0, drop: 0 }, B: { name: '小考', w: 0, drop: 0 } }, blank: 'zero', dec: 1, scheme: 'abcde', pass: 60, sort: 'orig', chartCol: 'avg' };
  root.append(toolHeader(t, { extra: '從 Excel 複製成績貼上（或匯入檔案），設定各項目的比例，自動算出加權平均、排名、等第與統計，並畫出成績分布圖。成績只在你的電腦上計算，不會上傳。' }));

  // ── 輸入 ──
  const paste = h('textarea', { class: 'dt-paste', rows: 5, placeholder: '在 Excel 選取整個成績表（第一列是標題，例如：座號、姓名、平時成績、期中考、期末考）→ 複製 → 在這裡貼上' });
  paste.addEventListener('paste', () => setTimeout(() => { s.sheets = []; renderSheetTabs(); load(parseCSV(paste.value.replace(/\r/g, ''))); }, 0));
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.txt', class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      if (/\.xlsx$/i.test(f.name)) {
        const all = (await parseXLSXAll(await f.arrayBuffer())).filter(sh => sh.rows.filter(r => r.some(c => String(c).trim())).length >= 2);
        if (!all.length) throw new Error('檔案中沒有成績資料');
        s.sheets = all; s.sheetIdx = 0; renderSheetTabs(); load(all[0].rows);
        if (all.length > 1) toast(`這個檔案有 ${all.length} 個分頁，可在上方切換，或選「全部分頁合併」一起排名`);
      } else { s.sheets = []; renderSheetTabs(); load(await readTableFile(f)); }
    } catch (err) { toast('匯入失敗：' + err.message, 'err'); }
  } });
  // ── 多個分頁（工作表）──
  const sheetTabs = h('div', { class: 'ct-list hidden', style: { marginTop: '10px' } });
  function renderSheetTabs() {
    sheetTabs.innerHTML = '';
    const sh = s.sheets || [];
    sheetTabs.classList.toggle('hidden', sh.length < 2); allSheetsLabel.classList.toggle('hidden', sh.length < 2);
    if (sh.length < 2) return;
    sh.forEach((x, i) => sheetTabs.append(h('button', { class: 'chip' + (s.sheetIdx === i ? ' on' : ''), onclick: () => { s.sheetIdx = i; renderSheetTabs(); load(x.rows, true); } }, x.name)));
    sheetTabs.append(h('button', { class: 'chip' + (s.sheetIdx === -1 ? ' on' : ''), onclick: () => { s.sheetIdx = -1; renderSheetTabs(); load(mergedSheets(), true); } }, '全部分頁合併'));
  }
  function mergedSheets() { // 標題相同的分頁合併，前面加上「分頁」欄
    const sh = s.sheets, head = sh[0].rows[0].map(v => String(v ?? '').trim());
    const same = sh.filter(x => JSON.stringify(x.rows[0].map(v => String(v ?? '').trim())) === JSON.stringify(head));
    if (same.length < sh.length) toast(`有 ${sh.length - same.length} 個分頁的標題列不同，沒有合併進來`, 'err');
    return [['分頁', ...head], ...same.flatMap(x => x.rows.slice(1).filter(r => r.some(c => String(c).trim())).map(r => [x.name, ...r]))];
  }
  function load(table, keep = false) {
    table = table.filter(r => r.some(c => String(c).trim()));
    if (table.length < 2) { toast('至少需要標題列和一位學生的資料', 'err'); return; }
    const width = Math.max(...table.map(r => r.length));
    s.head = Array.from({ length: width }, (_, i) => String(table[0][i] ?? '').trim() || `欄位${i + 1}`);
    s.rows = table.slice(1).map(r => Array.from({ length: width }, (_, i) => String(r[i] ?? '').trim()));
    const prev = keep ? Object.fromEntries((s.cols || []).map(c => [c.name, c])) : {};
    s.cols = s.head.map((name, i) => {
      const vals = s.rows.map(r => r[i]).filter(v => v !== ''), nums = vals.filter(v => num(v) != null);
      const isScore = vals.length > 0 && nums.length / vals.length >= 0.8 && !/座號|學號|號碼|編號|^no$|班級|年級|分頁/i.test(name);
      const p = prev[name];
      return p && p.score === isScore ? { i, name, score: isScore, use: p.use, w: p.w, group: p.group } : { i, name, score: isScore, use: isScore, w: 0, group: '' };
    });
    if (keep && Object.keys(prev).length) { paste.value = ''; renderWeights(); compute(); return; }
    // 名稱像「作業1、作業2…」「第1次小考」的欄位自動歸成群組 A（多次成績取平均）
    const seriesKey = n => (/\d+\s*$/.test(n) || /第.+次/.test(n) ? n.replace(/第?\s*[\d一二三四五六七八九十]+\s*次?|\d+\s*$/g, '').trim() : null);
    const keys = {}; s.cols.filter(c => c.score).forEach(c => { const k = seriesKey(c.name); if (k != null) (keys[k] ||= []).push(c); });
    const best = Object.entries(keys).sort((a, b) => b[1].length - a[1].length)[0];
    if (best && best[1].length >= 3) { best[1].forEach(c => { c.group = 'A'; }); s.groups.A.name = (best[0] || '平時') + '（平均）'; }
    equalWeights();
    paste.value = ''; renderWeights(); compute();
    toast(`已讀入 ${s.rows.length} 位學生、${s.cols.filter(c => c.score).length} 個成績項目` + (s.cols.some(c => c.group) ? `；${s.cols.filter(c => c.group).map(c => c.name).join("、")} 已自動歸成「${s.groups.A.name}」` : ""));
  }

  function parts() { // 參與加權的項目：獨立欄位＋有成員的群組
    const out = s.cols.filter(c => c.use && !c.group).map(c => ({ kind: 'col', c, get w() { return c.w; }, set w(v) { c.w = v; } }));
    for (const k of ['A', 'B']) if (s.cols.some(c => c.use && c.group === k)) out.push({ kind: 'group', k, g: s.groups[k], get w() { return s.groups[k].w; }, set w(v) { s.groups[k].w = v; } });
    return out;
  }
  function equalWeights() { const ps = parts(); ps.forEach(p => { p.w = Math.round(100 / ps.length * 10) / 10; }); }

  // ── 比例設定 ──
  const weightsBox = h('div', { class: 'gr-weights' });
  const wSum = h('small', { class: 'muted' });
  function renderWeights() {
    weightsBox.innerHTML = '';
    const scoreCols = s.cols.filter(c => c.score);
    if (!scoreCols.length) { weightsBox.append(h('p', { class: 'muted' }, '貼上成績後，這裡會列出各個成績項目，可以設定比例。')); return; }
    const gName = k => s.groups[k].name || `群組 ${k}`;
    for (const c of scoreCols) {
      const wIn = numberInput(c.w, { min: 0, max: 100, step: 0.5, style: { width: '76px' } }, v => { c.w = Number.isFinite(v) ? v : 0; compute(); });
      weightsBox.append(h('div', { class: 'gr-w' },
        checkbox(c.name, c.use, v => { c.use = v; renderWeights(); compute(); }),
        h('span', { class: 'row', style: { gap: '6px', flexWrap: 'nowrap' } },
          select([['', '獨立計分'], ['A', '併入 ' + gName('A')], ['B', '併入 ' + gName('B')]], c.group, v => { c.group = v; renderWeights(); compute(); }),
          c.group ? h('small', { class: 'muted', style: { width: '96px' } }, '（群組平均）') : h('span', { class: 'row', style: { gap: '2px', flexWrap: 'nowrap' } }, wIn, '%'))));
    }
    for (const k of ['A', 'B']) {
      const g = s.groups[k], members = s.cols.filter(c => c.use && c.group === k);
      if (!members.length) continue;
      weightsBox.append(h('div', { class: 'gr-group' },
        h('div', { class: 'row', style: { gap: '6px', flexWrap: 'nowrap' } },
          h('input', { type: 'text', value: g.name, style: { flex: 1, minWidth: '90px' }, oninput: e => { g.name = e.target.value; compute(); } }),
          numberInput(g.w, { min: 0, max: 100, step: 0.5, style: { width: '76px' } }, v => { g.w = Number.isFinite(v) ? v : 0; compute(); }), '%'),
        h('div', { class: 'row', style: { gap: '6px', marginTop: '6px' } },
          h('small', {}, `${members.length} 次成績取平均，扣掉最低`),
          select([0, 1, 2, 3, 4, 5].map(n => [n, n ? `${n} 個` : '不扣']), g.drop, v => { g.drop = +v; compute(); }),
          h('small', { class: 'muted' }, '（空白／請假會先被扣掉）'))));
    }
    weightsBox.append(h('div', { class: 'row', style: { marginTop: '6px' } },
      h('button', { class: 'btn small', onclick: () => { equalWeights(); renderWeights(); compute(); } }, '平均分配比例'),
      h('button', { class: 'btn small', onclick: () => { s.cols.filter(c => c.score && c.use).forEach(c => { c.group = 'A'; }); s.groups.A.name = '學期平均'; equalWeights(); renderWeights(); compute(); } }, '全部一起平均（不加權）'),
      wSum));
  }

  // ── 計算 ──
  let result = [];
  function compute() {
    const ps = parts().filter(p => p.w > 0), tw = ps.reduce((a, p) => a + p.w, 0);
    wSum.textContent = ps.length ? `比例合計 ${Math.round(tw * 10) / 10}%` + (Math.abs(tw - 100) > 0.01 ? '（不是 100% 也可以，會依比例換算）' : '') : '';
    result = calcGrades(s.rows, s.cols, s.groups, { blank: s.blank, dec: s.dec, cuts: SCHEMES[s.scheme].cuts });
    renderTable(); renderStats(); drawChart();
  }

  // ── 結果表 ──
  const tableBox = h('div', { class: 'dt-wrap', style: { maxHeight: '520px' } });
  const idCols = () => s.cols.filter(c => !c.score);
  const activeGroups = () => ['A', 'B'].filter(k => s.cols.some(c => c.use && c.group === k));
  function renderTable() {
    tableBox.innerHTML = '';
    if (!s.rows.length) { tableBox.append(h('p', { class: 'muted', style: { padding: '16px', textAlign: 'center' } }, '尚未輸入成績')); return; }
    const list = result.slice();
    if (s.sort === 'rank') list.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
    const shown = [...idCols(), ...s.cols.filter(c => c.score)], gk = activeGroups();
    const head = c => c.name + (!c.score ? '' : !c.use ? '（不計）' : c.group ? '' : `（${c.w}%）`);
    tableBox.append(h('table', { class: 'dt-table gr-table' },
      h('thead', {}, h('tr', {}, shown.map(c => h('th', {}, head(c))), gk.map(k => h('th', {}, `${s.groups[k].name}（${s.groups[k].w}%）`)), h('th', {}, '加權平均'), h('th', {}, '排名'), h('th', {}, '等第'))),
      h('tbody', {}, list.map(x => h('tr', { class: x.avg != null && x.avg < s.pass ? 'gr-fail' : '' },
        shown.map(c => h('td', { class: (c.score ? 'num' : '') + (x.dropped.has(c.i) ? ' gr-drop' : ''), title: x.dropped.has(c.i) ? '已扣除（最低或空白）' : '' }, x.r[c.i] === '' && c.use ? h('span', { class: 'gr-miss' }, x.dropped.has(c.i) ? '缺' : s.blank === 'zero' ? '缺(0)' : '缺') : x.r[c.i])),
        gk.map(k => h('td', { class: 'num' }, x.gavg[k] ?? '—')),
        h('td', { class: 'num b' }, x.avg ?? '—'), h('td', { class: 'num' }, x.rank ?? '—'), h('td', { class: 'b' }, x.grade))))));
  }

  // ── 統計 ──
  const statsBox = h('div', { class: 'dt-wrap' });
  function renderStats() {
    statsBox.innerHTML = '';
    if (!s.rows.length) return;
    const fmt = v => (v == null || !isFinite(v) ? '—' : Math.round(v * 10) / 10);
    const items = [{ name: '加權平均', vals: result.map(x => x.avg) }, ...activeGroups().map(k => ({ name: s.groups[k].name, vals: result.map(x => x.gavg[k]) })), ...s.cols.filter(c => c.score).map(c => ({ name: c.name, vals: s.rows.map(r => num(r[c.i])) }))];
    const cuts = SCHEMES[s.scheme].cuts, dist = {};
    result.forEach(x => { if (x.grade) dist[x.grade] = (dist[x.grade] || 0) + 1; });
    statsBox.append(h('table', { class: 'dt-table gr-table' },
      h('thead', {}, h('tr', {}, ['項目', '人數', '平均', '中位數', '標準差', '最高', '最低', `及格（≥${s.pass}）`].map(x => h('th', {}, x)))),
      h('tbody', {}, items.map(it => { const st = stats(it.vals), pass = it.vals.filter(v => v != null && v >= s.pass).length; return h('tr', {}, h('td', { class: 'b' }, it.name), h('td', { class: 'num' }, st.n || 0), h('td', { class: 'num' }, fmt(st.mean)), h('td', { class: 'num' }, fmt(st.median)), h('td', { class: 'num' }, fmt(st.sd)), h('td', { class: 'num' }, fmt(st.max)), h('td', { class: 'num' }, fmt(st.min)), h('td', { class: 'num' }, st.n ? `${pass} 人（${Math.round(pass / st.n * 100)}%）` : '—')); }))),
      h('p', { class: 'muted', style: { padding: '6px 10px', margin: 0, fontSize: '.88rem' } }, '等第人數：' + cuts.map(([, g]) => `${g} ${dist[g] || 0} 人`).join('、')));
    chartSel.innerHTML = '';
    [['avg', '加權平均'], ...activeGroups().map(k => ['g' + k, s.groups[k].name]), ...s.cols.filter(c => c.score).map(c => [String(c.i), c.name])].forEach(([v, l]) => chartSel.append(h('option', { value: v }, l)));
    chartSel.value = s.chartCol;
  }

  // ── 分布圖 ──
  const chart = h('canvas', { class: 'gr-chart' });
  const chartSel = h('select', { onchange: e => { s.chartCol = e.target.value; drawChart(); } });
  function chartData() {
    const gc = /^g[AB]$/.test(s.chartCol) ? s.chartCol[1] : null;
    const vals = s.chartCol === 'avg' ? result.map(x => x.avg) : gc ? result.map(x => x.gavg[gc]) : s.rows.map(r => num(r[+s.chartCol]));
    const name = s.chartCol === 'avg' ? '加權平均' : gc ? s.groups[gc].name : s.cols[+s.chartCol]?.name;
    return { vals: vals.filter(v => v != null), name };
  }
  function drawChart(target = chart, W = 900, H = 420) {
    const { vals, name } = chartData();
    const dpr = target === chart ? Math.min(2, devicePixelRatio || 1) : 1;
    target.width = W * dpr; target.height = H * dpr; if (target === chart) { target.style.width = '100%'; target.style.maxWidth = W + 'px'; }
    const g = target.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const F = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
    if (!vals.length) { g.fillStyle = '#888'; g.font = `16px ${F}`; g.textAlign = 'center'; g.fillText('尚無資料', W / 2, H / 2); return; }
    const bins = Array(10).fill(0); vals.forEach(v => { bins[Math.max(0, Math.min(9, Math.floor(v / 10)))]++; });
    const L = 56, R = 20, T = 56, B = 52, cw = (W - L - R) / 10, maxC = Math.max(...bins, 1), yMax = Math.ceil(maxC * 1.15);
    g.fillStyle = '#14202c'; g.font = `700 18px ${F}`; g.textAlign = 'left'; g.fillText(`${name}　成績分布（${vals.length} 人）`, L, 30);
    g.strokeStyle = '#e3e7ec'; g.fillStyle = '#6b7684'; g.font = `12px ${F}`; g.textAlign = 'right'; g.textBaseline = 'middle';
    const step = Math.max(1, Math.ceil(yMax / 5));
    for (let y = 0; y <= yMax; y += step) { const py = H - B - (H - T - B) * y / yMax; g.beginPath(); g.moveTo(L, py); g.lineTo(W - R, py); g.stroke(); g.fillText(y, L - 8, py); }
    bins.forEach((c, i) => {
      const x = L + i * cw + cw * 0.12, bw = cw * 0.76, bh = (H - T - B) * c / yMax, y = H - B - bh;
      g.fillStyle = i * 10 < s.pass ? '#e0a3a3' : '#4a90d0'; g.beginPath(); g.roundRect ? g.roundRect(x, y, bw, bh, [4, 4, 0, 0]) : g.rect(x, y, bw, bh); g.fill();
      g.fillStyle = '#14202c'; g.font = `600 13px ${F}`; g.textAlign = 'center'; g.textBaseline = 'bottom'; if (c) g.fillText(c, x + bw / 2, y - 3);
      g.fillStyle = '#6b7684'; g.font = `12px ${F}`; g.textBaseline = 'top'; g.fillText(i === 9 ? '90–100' : `${i * 10}–${i * 10 + 9}`, x + bw / 2, H - B + 8);
    });
    const st = stats(vals), mx = L + (W - L - R) * Math.min(100, st.mean) / 100;
    g.strokeStyle = '#d97706'; g.setLineDash([6, 4]); g.lineWidth = 2; g.beginPath(); g.moveTo(mx, T - 6); g.lineTo(mx, H - B); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#d97706'; g.font = `600 12px ${F}`; g.textAlign = mx > W - 120 ? 'right' : 'left'; g.textBaseline = 'bottom'; g.fillText(`平均 ${Math.round(st.mean * 10) / 10}`, mx + (mx > W - 120 ? -6 : 6), T - 4);
    g.fillStyle = '#6b7684'; g.textAlign = 'right'; g.fillText('分數', W - R, H - 8);
  }

  // ── 匯出 ──
  function exportRows() {
    const shown = [...idCols(), ...s.cols.filter(c => c.score)], gk = activeGroups();
    const list = s.sort === 'rank' ? result.slice().sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)) : result;
    return [[...shown.map(c => c.name), ...gk.map(k => s.groups[k].name), '加權平均', '排名', '等第', '扣除的成績'],
      ...list.map(x => [...shown.map(c => x.r[c.i]), ...gk.map(k => x.gavg[k] ?? ''), x.avg ?? '', x.rank ?? '', x.grade, [...x.dropped].map(i => `${s.cols[i].name}${x.r[i] === '' ? '(空白)' : '(' + x.r[i] + ')'}`).join('、')])];
  }
  async function exportXlsx() {
    if (!s.rows.length) { toast('請先輸入成績'); return; }
    const st = [['項目', '人數', '平均', '中位數', '標準差', '最高', '最低', '及格人數'],
      ...[{ name: '加權平均', vals: result.map(x => x.avg) }, ...activeGroups().map(k => ({ name: s.groups[k].name, vals: result.map(x => x.gavg[k]) })), ...s.cols.filter(c => c.score).map(c => ({ name: c.name, vals: s.rows.map(r => num(r[c.i])) }))].map(it => { const q = stats(it.vals), r1 = v => (v == null ? '' : Math.round(v * 100) / 100); return [it.name, q.n || 0, r1(q.mean), r1(q.median), r1(q.sd), r1(q.max), r1(q.min), it.vals.filter(v => v != null && v >= s.pass).length]; }),
      [], ['比例設定'], ...s.cols.filter(c => c.use && !c.group).map(c => [c.name, c.w + '%']), ...activeGroups().map(k => [s.groups[k].name, s.groups[k].w + '%', `平均 ${s.cols.filter(c => c.use && c.group === k).map(c => c.name).join('、')}`, s.groups[k].drop ? `扣掉最低 ${s.groups[k].drop} 個（空白先扣）` : '不扣']), ['空白成績', s.blank === 'zero' ? '以 0 分計' : '不列入計算']];
    const sheets = [{ name: s.sheets?.length > 1 && s.sheetIdx >= 0 ? s.sheets[s.sheetIdx].name : '成績', rows: exportRows() }, { name: '統計', rows: st }];
    if (s.sheets?.length > 1 && allSheetsOut.checked) { // 每個分頁用同樣設定各算一次
      const keepIdx = s.sheetIdx, saved = { head: s.head, rows: s.rows, cols: s.cols, result };
      sheets.length = 0;
      s.sheets.forEach((x, i) => { s.sheetIdx = i; load(x.rows, true); sheets.push({ name: x.name.slice(0, 31), rows: exportRows() }); });
      if (s.sheets.length > 1) { s.sheetIdx = -1; load(mergedSheets(), true); sheets.push({ name: '全部合併排名', rows: exportRows() }); }
      s.sheetIdx = keepIdx; Object.assign(s, { head: saved.head, rows: saved.rows, cols: saved.cols }); result = saved.result; renderTable(); renderStats(); drawChart(); renderSheetTabs();
      sheets.push({ name: '設定', rows: st.slice(st.findIndex(r => r[0] === '比例設定')) });
    }
    await saveAsFile(() => makeXlsx(sheets), '成績計算結果.xlsx');
  }

  const allSheetsOut = h('input', { type: 'checkbox', checked: true });
  const allSheetsLabel = h('label', { class: 'check hidden', style: { fontSize: '.88rem' } }, allSheetsOut, ' 匯出所有分頁');
  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '1. 貼上或匯入成績'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary small', onclick: () => file.click() }, '匯入 Excel／CSV'), h('button', { class: 'btn small', onclick: () => { s.sheets = []; renderSheetTabs(); load(parseCSV(SAMPLE)); } }, '用範例試試看'), file),
    sheetTabs, paste,
    h('h3', { style: { marginTop: '18px' } }, '2. 各項目比例'), weightsBox,
    h('h3', { style: { marginTop: '18px' } }, '3. 計算方式'),
    h('div', { class: 'fields' },
      field('空白（缺考）', select([['zero', '以 0 分計算'], ['skip', '不列入（用其他項目換算）']], s.blank, v => { s.blank = v; compute(); })),
      field('小數位數', select([[0, '整數'], [1, '1 位'], [2, '2 位']], s.dec, v => { s.dec = +v; compute(); })),
      field('等第', select(Object.entries(SCHEMES).map(([k, v]) => [k, v.label]), s.scheme, v => { s.scheme = v; compute(); })),
      field('及格分數', numberInput(s.pass, { min: 0, max: 100 }, v => { if (Number.isFinite(v)) { s.pass = v; compute(); } })),
      field('排列', select([['orig', '依原本順序（座號）'], ['rank', '依名次']], s.sort, v => { s.sort = v; renderTable(); }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '排名：同分同名次（例如兩人並列第 2，下一位是第 4）。等第依加權平均（四捨五入後）判斷。'));

  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '成績分布圖'), chartSel),
      h('div', { style: { marginTop: '10px' } }, chart),
      h('div', { class: 'actions' }, h('button', { class: 'btn small', onclick: async () => { const c = document.createElement('canvas'); drawChart(c, 1200, 560); await saveAsFile(await canvasToBlob(c, 'image/png'), '成績分布圖.png'); } }, '儲存圖表（PNG）…')),
      h('h3', { style: { marginTop: '16px' } }, '統計'), statsBox)));
  root.append(h('div', { class: 'panel' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '計算結果'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(exportRows().map(r => r.join('\t')).join('\n')); toast('已複製，可以直接貼回 Excel'); } catch { toast('無法複製', 'err'); } } }, '複製（貼回 Excel）'),
        allSheetsLabel,
        h('button', { class: 'btn primary small', onclick: exportXlsx }, '下載 Excel…'))),
    h('div', { style: { marginTop: '10px' } }, tableBox),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '紅底表示加權平均未達及格分數；「缺」表示該項目空白。')));
  renderWeights(); renderTable(); drawChart();
}
