// 隨機抽籤／點名／分組：名單只在本機處理
import { h, toolHeader, field, segmented, checkbox, numberInput, toast, saveAsFile } from '../core/ui.js';
import { readTableFile } from '../core/table-import.js';

const KEY = 'hsnu-picker-list';
export const rand = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
export function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export function parseNames(text) {
  return text.split(/\r?\n/).map(l => l.replace(/\t+/g, ' ').trim()).filter(Boolean);
}
// 分組：by='size' 每組人數、by='count' 組數；人數盡量平均
export function makeGroups(names, by, n) {
  const list = shuffle(names);
  const groups = Math.max(1, by === 'size' ? Math.ceil(list.length / Math.max(1, n)) : Math.min(n, list.length || 1));
  const out = Array.from({ length: groups }, () => []);
  list.forEach((name, i) => out[i % groups].push(name));
  return out;
}

export function render(root, t) {
  let names = [];
  let drawn = [];
  const s = { mode: 'draw', count: 1, noRepeat: true, by: 'size', n: 4, remember: false };
  try { const saved = localStorage.getItem(KEY); if (saved) { s.remember = true; } } catch { }

  root.append(toolHeader(t, { extra: '輸入或匯入名單後，隨機抽人、點名或分組。名單只在這台裝置處理，不會上傳；投影時可切換全螢幕。' }));

  // ── 名單 ──
  const ta = h('textarea', { rows: 8, placeholder: '一行一位，例如：\n01 王小明\n02 林小華\n03 陳大同', oninput: () => setNames(parseNames(ta.value)) });
  const countEl = h('span', { class: 'muted' }, '0 人');
  const rangeA = numberInput(1, { min: 1, style: { width: '90px' } }), rangeB = numberInput(36, { min: 1, style: { width: '90px' } });
  function setNames(list, fromInput = true) {
    names = list; drawn = drawn.filter(x => names.includes(x));
    countEl.textContent = `${names.length} 人`;
    if (!fromInput) ta.value = names.join('\n');
    if (s.remember) try { localStorage.setItem(KEY, names.join('\n')); } catch { }
    renderDrawn();
  }
  const listPanel = h('div', { class: 'panel' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '名單'), countEl),
    h('div', { style: { marginTop: '10px' } }, ta),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      h('span', { class: 'muted' }, '快速產生座號'), rangeA, h('span', {}, '到'), rangeB,
      h('button', { class: 'btn small', onclick: () => {
        const a = parseInt(rangeA.value) || 1, b = parseInt(rangeB.value) || a;
        if (b - a > 500) return toast('一次最多 500 號', 'err');
        setNames(Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String(Math.min(a, b) + i).padStart(2, '0') + ' 號'), false);
      } }, '產生')),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('label', { class: 'btn small' }, '匯入 Excel／CSV', h('input', { type: 'file', class: 'hidden', accept: '.csv,.txt,.xlsx', onchange: async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try {
          let rows = await readTableFile(f);
          if (rows.length && /姓名|名字|name|座號|學號/i.test(rows[0].join(''))) rows = rows.slice(1);
          setNames(rows.map(r => r.filter(c => String(c).trim()).slice(0, 2).join(' ').trim()).filter(Boolean), false);
          toast(`已匯入 ${names.length} 人（取前兩欄，例如座號＋姓名）`);
        } catch (err) { toast(err.message, 'err'); }
      } })),
      h('button', { class: 'btn small', onclick: () => setNames(shuffle(names), false) }, '打亂順序'),
      h('button', { class: 'btn small', onclick: () => { setNames([], false); } }, '清空')),
    checkbox('記住這份名單（只存在這台裝置，公用電腦請勿勾選）', s.remember, v => {
      s.remember = v;
      try { if (v) localStorage.setItem(KEY, names.join('\n')); else localStorage.removeItem(KEY); } catch { }
    }));

  // ── 舞台（抽籤結果，可全螢幕） ──
  const stageText = h('div', { class: 'stage-text' }, '準備好了');
  const stageSub = h('div', { class: 'stage-sub' }, '');
  const stage = h('div', { class: 'stage' }, stageText, stageSub,
    h('button', { class: 'btn small stage-fs', onclick: () => { const el = stage; if (document.fullscreenElement) document.exitFullscreen(); else (el.requestFullscreen || el.webkitRequestFullscreen || (() => toast('此瀏覽器不支援全螢幕', 'err'))).call(el); } }, '全螢幕'));
  const drawnBox = h('div', { class: 'drawn' });
  function renderDrawn() {
    drawnBox.innerHTML = '';
    if (!drawn.length) return;
    drawnBox.append(h('div', { class: 'muted', style: { fontSize: '.85rem', marginBottom: '6px' } }, `已抽出 ${drawn.length}／${names.length}`),
      h('div', { class: 'row' }, drawn.map((x, i) => h('span', { class: 'pill-name' }, `${i + 1}. ${x}`))));
  }
  let rolling = false;
  async function draw() {
    if (rolling) return;
    const pool = s.noRepeat ? names.filter(x => !drawn.includes(x)) : names.slice();
    if (!names.length) return toast('請先輸入名單', 'err');
    if (!pool.length) return toast('全部都抽過了，可按「重新開始」', 'err');
    const k = Math.min(Math.max(1, s.count | 0), pool.length);
    rolling = true; drawBtn.disabled = true;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const end = performance.now() + (reduce ? 0 : 1200);
    while (performance.now() < end) {
      stageText.textContent = pool[rand(pool.length)];
      stageText.classList.add('rolling');
      await new Promise(r => setTimeout(r, 60 + (1 - (end - performance.now()) / 1200) * 90));
    }
    stageText.classList.remove('rolling');
    const picked = shuffle(pool).slice(0, k);
    drawn.push(...picked);
    stageText.textContent = picked.join('、');
    stageText.style.fontSize = picked.join('').length > 12 ? 'clamp(1.6rem, 6vw, 4rem)' : '';
    stageSub.textContent = s.noRepeat ? `剩下 ${pool.length - k} 人未抽` : '';
    renderDrawn();
    rolling = false; drawBtn.disabled = false;
  }
  const drawBtn = h('button', { class: 'btn primary big', onclick: draw }, '開始抽籤');

  // ── 分組 ──
  const groupsBox = h('div');
  let lastGroups = [];
  function doGroups() {
    if (!names.length) return toast('請先輸入名單', 'err');
    lastGroups = makeGroups(names, s.by, s.n);
    groupsBox.innerHTML = '';
    groupsBox.append(h('div', { class: 'groups' }, lastGroups.map((g, i) => h('div', { class: 'group' }, h('b', {}, `第 ${i + 1} 組`), h('small', {}, `${g.length} 人`), h('ol', {}, g.map(x => h('li', {}, x)))))),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(lastGroups.map((g, i) => `第 ${i + 1} 組：${g.join('、')}`).join('\n')); toast('已複製分組結果'); } catch { toast('無法複製', 'err'); } } }, '複製結果'),
        h('button', { class: 'btn', onclick: () => saveAsFile(new Blob(['﻿組別,名單\r\n' + lastGroups.flatMap((g, i) => g.map(x => `第 ${i + 1} 組,"${x.replace(/"/g, '""')}"`)).join('\r\n')], { type: 'text/csv' }), '分組結果.csv') }, '儲存 CSV…'),
        h('button', { class: 'btn', onclick: doGroups }, '重新分組')));
  }

  const drawPanel = h('div', {},
    h('div', { class: 'fields' },
      field('一次抽幾人', numberInput(s.count, { min: 1 }, v => { s.count = v || 1; })),
      h('div', { class: 'field' }, h('span', {}, '規則'), checkbox('抽過的人不再抽中', s.noRepeat, v => { s.noRepeat = v; }))),
    h('div', { class: 'actions' }, drawBtn, h('button', { class: 'btn', onclick: () => { drawn = []; renderDrawn(); stageText.textContent = '準備好了'; stageSub.textContent = ''; stageText.style.fontSize = ''; } }, '重新開始')),
    drawnBox);
  const groupInput = numberInput(s.n, { min: 1 }, v => { s.n = Math.max(1, v | 0); });
  const groupPanel = h('div', { class: 'hidden' },
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, h('span', {}, '分組方式'), segmented([['size', '每組幾人'], ['count', '分成幾組']], s.by, v => { s.by = v; })),
      field('數量', groupInput)),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary big', onclick: doGroups }, '隨機分組')),
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '人數無法整除時，會平均分配到各組（例如 37 人每組 4 人 → 10 組，有些組 3 人）。'),
    groupsBox);

  root.append(h('div', { class: 'layout-2' }, listPanel,
    h('div', { class: 'panel' },
      segmented([['draw', '抽籤／點名'], ['group', '分組']], s.mode, v => { s.mode = v; drawPanel.classList.toggle('hidden', v !== 'draw'); groupPanel.classList.toggle('hidden', v !== 'group'); stage.classList.toggle('hidden', v !== 'draw'); }),
      h('div', { style: { marginTop: '14px' } }, stage), h('div', { style: { marginTop: '14px' } }, drawPanel, groupPanel))));

  try { const saved = localStorage.getItem(KEY); if (saved) setNames(parseNames(saved), false); } catch { }
}
