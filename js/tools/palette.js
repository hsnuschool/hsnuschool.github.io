// 色票擷取與配色：從圖片取出主要顏色、點選取色、產生配色組合
import { h, toolHeader, field, select, toast, saveAsFile } from '../core/ui.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { rgbToHex, rgbToHsl, hslToRgb, hexToRgb, readableOn, rgbToCmyk } from '../core/color.js';

// k-means 取主色；回傳 [{ rgb, share }]，依占比排序
export function extractColors(data, k = 6, iters = 12) {
  const px = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) px.push([data[i], data[i + 1], data[i + 2]]);
  if (!px.length) return [];
  // k-means++ 初始化（固定種子讓同一張圖結果穩定）
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const cents = [px[Math.floor(rnd() * px.length)].slice()];
  while (cents.length < k) {
    const dist = px.map(p => Math.min(...cents.map(c => d2(p, c))));
    const sum = dist.reduce((a, b) => a + b, 0) || 1;
    let r = rnd() * sum, idx = 0;
    for (; idx < dist.length - 1 && (r -= dist[idx]) > 0; idx++);
    cents.push(px[idx].slice());
  }
  let assign = new Array(px.length).fill(0);
  for (let it = 0; it < iters; it++) {
    const sums = cents.map(() => [0, 0, 0, 0]);
    px.forEach((p, i) => { let best = 0, bd = Infinity; cents.forEach((c, j) => { const d = d2(p, c); if (d < bd) { bd = d; best = j; } }); assign[i] = best; const s = sums[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; });
    sums.forEach((s, j) => { if (s[3]) cents[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const counts = cents.map(() => 0); assign.forEach(a => counts[a]++);
  return cents.map((c, j) => ({ rgb: c.map(Math.round), share: counts[j] / px.length })).filter(c => c.share > 0).sort((a, b) => b.share - a.share);
}

export function harmonies(rgb) {
  const [hh, s, l] = rgbToHsl(...rgb);
  const at = (dh, ds = 0, dl = 0) => hslToRgb((hh + dh + 360) % 360, Math.max(0, Math.min(100, s + ds)), Math.max(0, Math.min(100, l + dl)));
  return [
    ['互補色', [rgb, at(180)]],
    ['類似色', [at(-30), rgb, at(30)]],
    ['三等分配色', [rgb, at(120), at(240)]],
    ['分裂互補', [rgb, at(150), at(210)]],
    ['同色系深淺', [at(0, 0, -30), at(0, 0, -15), rgb, at(0, 0, 15), at(0, 0, 30)]],
  ];
}

export function render(root, t) {
  let img = null, colors = [], base = [31, 127, 209], k = 6;
  root.append(toolHeader(t, { extra: '上傳作品或參考圖片，自動取出主要配色，也可以點圖片任意位置取色，並產生互補、類似、三等分等配色組合。' }));
  const canvas = h('canvas', { class: 'cropper-canvas', style: { cursor: 'crosshair' }, title: '點一下取色' });
  const imgBox = h('div', { class: 'cropper hidden' }, canvas);
  const swBox = h('div', { class: 'swatches' });
  const harmBox = h('div');

  const swatch = (rgb, extra) => {
    const hex = rgbToHex(...rgb);
    return h('button', { class: 'swatch', style: { background: hex, color: readableOn(...rgb) }, title: '點一下複製色碼並設為配色基準', onclick: async () => { base = rgb; drawHarm(); try { await navigator.clipboard.writeText(hex); toast(`已複製 ${hex}`); } catch { } } },
      h('b', {}, hex), h('small', {}, `RGB ${rgb.join(', ')}`), extra ? h('small', {}, extra) : null);
  };
  function drawSw() { swBox.innerHTML = ''; colors.forEach(c => swBox.append(swatch(c.rgb, `${Math.round(c.share * 100)}%`))); }
  function drawHarm() {
    harmBox.innerHTML = '';
    harmBox.append(h('div', { class: 'row', style: { marginBottom: '10px' } }, h('span', { class: 'muted' }, '配色基準：'), h('input', { type: 'color', value: rgbToHex(...base), style: { width: '56px', height: '40px' }, oninput: e => { base = hexToRgb(e.target.value); drawHarm(); } }), h('b', {}, rgbToHex(...base)), h('span', { class: 'muted', style: { fontSize: '.82rem' } }, `CMYK 約 ${rgbToCmyk(...base).join('/')}`)));
    for (const [name, list] of harmonies(base)) harmBox.append(h('div', { style: { marginBottom: '12px' } }, h('div', { style: { fontWeight: 600, fontSize: '.9rem', marginBottom: '6px' } }, name), h('div', { class: 'swatches' }, list.map(c => swatch(c)))));
  }
  function analyse() {
    const s = Math.min(1, 140 / Math.max(img.width, img.height));
    const c = makeCanvas(img.width * s, img.height * s), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img.source, 0, 0, c.width, c.height);
    colors = extractColors(g.getImageData(0, 0, c.width, c.height).data, k);
    releaseCanvas(c);
    if (colors[0]) { base = colors[0].rgb; }
    drawSw(); drawHarm();
  }
  function drawImg() {
    const maxW = Math.min(imgBox.clientWidth - 20 || 700, 900), maxH = window.innerHeight * 0.5;
    const sc = Math.min(maxW / img.width, maxH / img.height, 1);
    canvas.width = Math.round(img.width * sc); canvas.height = Math.round(img.height * sc);
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(img.source, 0, 0, canvas.width, canvas.height);
  }
  canvas.addEventListener('click', e => {
    const b = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - b.left) * canvas.width / b.width), y = Math.floor((e.clientY - b.top) * canvas.height / b.height);
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
    const rgb = [d[0], d[1], d[2]];
    if (!colors.some(c => rgbToHex(...c.rgb) === rgbToHex(...rgb))) colors.unshift({ rgb, share: 0 });
    base = rgb; drawSw(); drawHarm(); toast(`已取色 ${rgbToHex(...rgb)}`);
  });
  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { if (img) img.close(); img = await decodeImage(f); imgBox.classList.remove('hidden'); drawImg(); analyse(); } catch (err) { toast(err.message, 'err'); }
  } });

  async function exportCard() {
    if (!colors.length) return toast('請先選擇圖片', 'err');
    const list = colors.slice(0, 10), W = 1200, sw = W / list.length, H = 520;
    const c = makeCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    list.forEach((col, i) => {
      const hex = rgbToHex(...col.rgb);
      g.fillStyle = hex; g.fillRect(i * sw, 0, sw, 380);
      g.fillStyle = '#111'; g.font = '600 26px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center';
      g.fillText(hex, i * sw + sw / 2, 430);
      g.font = '18px sans-serif'; g.fillStyle = '#555'; g.fillText(col.rgb.join(', '), i * sw + sw / 2, 465);
      if (col.share) g.fillText(Math.round(col.share * 100) + '%', i * sw + sw / 2, 495);
    });
    const blob = await canvasToBlob(c, 'image/png'); releaseCanvas(c);
    await saveAsFile(blob, '色票.png');
  }

  root.append(h('div', { class: 'layout-2' },
    h('div', { class: 'panel' },
      h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇一張圖片'), h('small', {}, '作品照片、海報、風景照都可以'), pick),
      h('div', { style: { marginTop: '12px' } }, imgBox),
      h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '提示：在圖片上點一下，可以取出那一點的顏色。')),
    h('div', { class: 'panel' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '主要顏色'),
        h('div', { class: 'row' }, select([[4, '4 色'], [6, '6 色'], [8, '8 色'], [10, '10 色']], k, v => { k = +v; if (img) analyse(); }))),
      h('div', { style: { marginTop: '10px' } }, swBox),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: exportCard }, '儲存色票圖…'),
        h('button', { class: 'btn', onclick: async () => { if (!colors.length) return; try { await navigator.clipboard.writeText(colors.map(c => rgbToHex(...c.rgb)).join(', ')); toast('已複製全部色碼'); } catch { toast('無法複製', 'err'); } } }, '複製全部色碼')),
      h('h3', { style: { marginTop: '20px' } }, '配色建議'), harmBox)));
  root.append(inspiration());
  drawHarm();
}

// 外部配色靈感網站（只是連結，本站不傳送任何資料）
const SITES = [
  ['配色工具', [
    ['Adobe Color', 'https://color.adobe.com/zh/create/color-wheel', '色輪配色規則、從圖片取色、色盲檢查，最專業'],
    ['Coolors', 'https://coolors.co/', '按空白鍵快速產生配色，可鎖定喜歡的顏色'],
    ['Paletton', 'https://paletton.com/', '經典色輪工具，看單色、互補、三角配色'],
    ['Colormind', 'http://colormind.io/', 'AI 從照片、電影、名畫學來的配色'],
  ]],
  ['配色靈感', [
    ['Color Hunt', 'https://colorhunt.co/', '設計師精選的四色組合，每天更新'],
    ['Khroma', 'https://www.khroma.co/', 'AI 依你挑的喜好顏色無限推薦配色'],
    ['Adobe Color 趨勢', 'https://color.adobe.com/zh/trends', 'Behance 熱門作品的流行配色'],
  ]],
  ['東方傳統色', [
    ['NIPPON COLORS 日本傳統色', 'https://nipponcolors.com/', '250 種日本傳統色，畫面很美，適合上課展示'],
    ['和色大辞典', 'https://www.colordic.org/w', '460 多種和色，附 RGB／CMYK 色碼'],
    ['中國傳統色', 'https://colors.xiaoxiaodong.ai/', '742 種中國傳統色卡，附配色推薦'],
  ]],
];
function inspiration() {
  return h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '配色靈感網站'),
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '以下是外部網站（會另開新分頁），本站不會傳送你的圖片或任何資料。'),
    ...SITES.map(([group, list]) => h('div', { style: { marginTop: '12px' } },
      h('div', { class: 'muted', style: { fontSize: '.8rem', fontWeight: 700, marginBottom: '6px' } }, group),
      h('div', { class: 'site-grid' }, ...list.map(([name, url, desc]) =>
        h('a', { class: 'site-card', href: url, target: '_blank', rel: 'noopener noreferrer' }, h('b', {}, name, ' ↗'), h('small', {}, desc)))))));
}
