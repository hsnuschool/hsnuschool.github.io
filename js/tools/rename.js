import { h, toolHeader, field, splitName, sanitizeName } from '../core/ui.js';
import { createBatch } from '../core/batch.js';

export function render(root, t) {
  const s = { find: '', replace: '', start: 1 };
  root.append(toolHeader(t, { extra: '依規則一次重新命名多個檔案（任何格式皆可），檔案內容完全不變，最後打包成 ZIP 下載。' }));
  root.append(h('div', { class: 'panel' },
    h('h3', {}, '命名規則'),
    h('p', { class: 'muted' }, '在下方「輸出檔名規則」設定格式，例如「1659班_作品_{n}」或「{date}_{name}」。副檔名會自動保留。'),
    h('div', { class: 'fields' },
      field('起始編號', h('input', { type: 'number', value: s.start, min: 0, oninput: e => { s.start = parseInt(e.target.value) || 0; } })),
      field('將原檔名中的文字…', h('input', { type: 'text', placeholder: '例如 IMG_', oninput: e => { s.find = e.target.value; } })),
      field('取代為', h('input', { type: 'text', placeholder: '留空 = 刪除', oninput: e => { s.replace = e.target.value; } }))),
    h('p', { class: 'muted', style: { fontSize: '.85rem', marginTop: '10px' } }, '檔案順序可用 ↑ ↓ 調整，{n} 會依照清單順序編號。')));

  const batch = createBatch({
    accept: '*/*', hint: '任何檔案都可以，順序會決定流水號', defaultPattern: '{name}{n}', zipName: '重新命名.zip', sortable: true, showThumbs: true, showSaving: false,
    startLabel: '套用命名',
    process: async (file, ctx) => {
      const [base, ext] = splitName(file.name);
      const n = String(ctx.index + s.start).padStart(Math.max(2, String(batch.getFiles().length + s.start).length), '0');
      // 以「替換後的原檔名」與自訂起始編號計算
      const replaced = s.find ? base.split(s.find).join(s.replace) : base;
      const pattern = root.__pattern();
      const d = new Date();
      const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const out = sanitizeName(pattern.replaceAll('{name}', replaced).replaceAll('{n}', n).replaceAll('{date}', date));
      return [{ name: out + (ext ? '.' + ext.toLowerCase() : ''), blob: file }];
    },
  });
  root.__pattern = () => batch.el.querySelector('.field.wide input').value || '{name}';
  root.append(h('div', { class: 'panel' }, batch.el));
}
