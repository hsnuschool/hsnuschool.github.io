// 中英文字數統計（學習歷程、作文、自傳常用）
import { h, toolHeader, field, numberInput } from '../core/ui.js';

export function countText(s) {
  const cjk = (s.match(/[㐀-䶿一-鿿豈-﫿\u{20000}-\u{2fa1f}]/gu) || []).length;
  const kana = (s.match(/[぀-ヿ]/g) || []).length;
  const words = (s.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || []).length;
  const nums = (s.match(/\d+(?:[.,]\d+)*/g) || []).length;
  const punct = (s.match(/[　-〿＀-￯.,!?;:'"()\[\]{}<>\-—…、]/g) || []).length;
  const noSpace = [...s.replace(/\s/g, '')].length;
  const all = [...s.replace(/\r?\n/g, '')].length;
  const lines = s ? s.split(/\r?\n/).length : 0;
  const paras = s.split(/\n\s*\n|\r\n\s*\r\n/).filter(p => p.trim()).length;
  // 常見計算：中文字＋英文單字＋數字（多數學校與比賽採此算法）
  const mixed = cjk + kana + words + nums;
  return { cjk: cjk + kana, words, nums, punct, noSpace, all, lines, paras, mixed };
}

export function render(root, t) {
  let limit = 0;
  root.append(toolHeader(t, { extra: '貼上文章即時統計中文字、英文單字、標點與段落，可設定字數上限，適合學習歷程自述、作文與報告。' }));
  const ta = h('textarea', { rows: 14, placeholder: '在這裡貼上或輸入文字…', style: { minHeight: '320px', fontSize: '16px' } });
  const stats = h('div', { class: 'stat-grid' });
  const limitBar = h('div', { class: 'progress-all', style: { marginTop: '10px' } }, h('i'));
  const limitText = h('div', { class: 'muted', style: { fontSize: '.88rem', marginTop: '6px' } });
  const cell = (n, l, strong) => h('div', { class: 'stat' + (strong ? ' strong' : '') }, h('b', {}, n.toLocaleString()), h('span', {}, l));
  function update() {
    const c = countText(ta.value);
    stats.innerHTML = '';
    stats.append(cell(c.mixed, '總字數（中文字＋英文單字＋數字）', true), cell(c.noSpace, '字元數（不含空白）'), cell(c.all, '字元數（含空白）'), cell(c.cjk, '中文字'), cell(c.words, '英文單字'), cell(c.nums, '數字'), cell(c.punct, '標點符號'), cell(c.paras, '段落'), cell(c.lines, '行數'));
    if (limit > 0) {
      const used = c.mixed, pct = Math.min(100, used / limit * 100);
      limitBar.firstChild.style.width = pct + '%';
      limitBar.firstChild.style.background = used > limit ? 'var(--danger)' : 'var(--accent)';
      limitText.textContent = used > limit ? `超過上限 ${used - limit} 字` : `還可以寫 ${limit - used} 字（${Math.round(pct)}%）`;
      limitText.style.color = used > limit ? 'var(--danger)' : '';
    } else { limitBar.firstChild.style.width = '0'; limitText.textContent = ''; }
  }
  ta.addEventListener('input', update);
  root.append(h('div', { class: 'layout-2' },
    h('div', { class: 'panel' }, ta),
    h('div', { class: 'panel' }, h('h3', {}, '統計結果'), stats,
      h('div', { class: 'fields', style: { marginTop: '16px' } }, field('字數上限（0 = 不設定）', numberInput(0, { min: 0, step: 50 }, v => { limit = Math.max(0, v || 0); update(); }))),
      h('div', { class: 'row', style: { marginTop: '8px' } }, [100, 300, 500, 800, 1000, 1500].map(n => h('button', { class: 'btn small', onclick: e => { limit = n; e.target.closest('.panel').querySelector('input').value = n; update(); } }, n + ' 字'))),
      limitBar, limitText,
      h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '12px' } }, '各單位計算方式可能不同（有的含標點、有的不含），請以簡章說明為準；本工具同時列出多種算法供參考。'))));
  update();
}
