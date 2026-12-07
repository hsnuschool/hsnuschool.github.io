import { h, toolHeader, field, segmented, select, numberInput, rangeInput, checkbox, toast, downloadBlob, saveAsFile, sanitizeName, formatBytes } from '../core/ui.js';
import { encodeQR } from '../core/qr-encoder.js';
import { decodeImage, makeCanvas, canvasToBlob, releaseCanvas } from '../core/image.js';
import { readTableFile } from '../core/table-import.js';
import { getJSZip } from '../core/loader.js';

const esc = s => String(s).replace(/[\\;,:"]/g, m => '\\' + m);

// 純文字轉成說明頁網址：文字放在 # 後面（不會傳到伺服器），iPhone 掃描會開網頁而不是丟去搜尋
export const PAGE_BASE = /\.github\.io$/i.test(location.hostname) ? location.origin : 'https://hsnuschool.github.io';
export function textToPageUrl(text) {
  const bytes = new TextEncoder().encode(text.replace(/\r/g, ''));
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return `${PAGE_BASE}/t/#b.` + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildContent(type, d) {
  switch (type) {
    case 'url': { let u = (d.url || '').trim(); if (u && !/^[a-z][\w+.-]*:/i.test(u)) u = 'https://' + u; return u; }
    case 'text': return d.text && d.asPage ? textToPageUrl(d.text) : (d.text || '');
    case 'wifi': return `WIFI:T:${d.enc || 'WPA'};S:${esc(d.ssid || '')};${d.enc === 'nopass' ? '' : `P:${esc(d.pass || '')};`}${d.hidden ? 'H:true;' : ''};`;
    case 'email': {
      const qs = [d.subject && 'subject=' + encodeURIComponent(d.subject), d.body && 'body=' + encodeURIComponent(d.body)].filter(Boolean).join('&');
      return `mailto:${(d.email || '').trim()}${qs ? '?' + qs : ''}`;
    }
    case 'vcard': return ['BEGIN:VCARD', 'VERSION:3.0', `N:${d.name || ''};;;;`, `FN:${d.name || ''}`, d.org && `ORG:${d.org}`, d.title && `TITLE:${d.title}`, d.tel && `TEL;TYPE=CELL:${d.tel}`, d.email && `EMAIL:${d.email}`, d.web && `URL:${d.web}`, 'END:VCARD'].filter(Boolean).join('\n');
    default: return '';
  }
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function readability(o) {
  const issues = [];
  const lf = luminance(o.fg), lb = luminance(o.bg);
  const ratio = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
  if (lf > lb) issues.push(['warn', '前景比背景亮（反白），部分掃描 App 無法讀取，建議深色圖案配淺色背景。']);
  if (ratio < 3) issues.push(['danger', `前景與背景對比太低（${ratio.toFixed(1)}:1），很可能掃不到，建議至少 4:1。`]);
  else if (ratio < 4.5) issues.push(['warn', `對比偏低（${ratio.toFixed(1)}:1），在投影或列印時可能較難掃描。`]);
  if (o.logo && o.logoScale > 0.24) issues.push(['danger', 'Logo 太大，可能遮住過多資料，建議不超過 22%。']);
  if (o.margin < 2) issues.push(['warn', '四周留白太少，貼在深色背景上時可能不易辨識，建議至少 4 格。']);
  return issues;
}

// 繪製 QR Code 到畫布
export function drawQR(o) {
  const qr = encodeQR(o.content, { ecl: o.logo ? 'H' : o.ecl });
  const n = qr.size + o.margin * 2;
  const cell = Math.max(1, Math.floor(o.size / n));
  const qrPx = Math.max(o.size, cell * n);
  const off = Math.floor((qrPx - cell * n) / 2); // 補足到指定尺寸，QR 置中
  const capH = o.caption ? Math.round(qrPx * 0.12 * (o.captionScale || 1)) : 0;
  const c = makeCanvas(qrPx, qrPx + capH);
  const g = c.getContext('2d');
  g.fillStyle = o.bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = o.fg;
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.modules[y][x]) {
    if (o.dots && !isFinderModule(x, y, qr.size)) {
      g.beginPath(); g.arc(off + (x + o.margin + 0.5) * cell, off + (y + o.margin + 0.5) * cell, cell * 0.45, 0, Math.PI * 2); g.fill();
    } else g.fillRect(off + (x + o.margin) * cell, off + (y + o.margin) * cell, cell, cell);
  }
  if (o.logo) {
    const lw = qrPx * o.logoScale, lh = lw * o.logo.height / o.logo.width;
    const pad = cell * 0.8;
    const cx = qrPx / 2, cy = qrPx / 2;
    g.fillStyle = o.bg;
    roundRect(g, cx - lw / 2 - pad, cy - lh / 2 - pad, lw + pad * 2, lh + pad * 2, cell * 1.2); g.fill();
    g.drawImage(o.logo.source, cx - lw / 2, cy - lh / 2, lw, lh);
  }
  if (o.caption) {
    g.fillStyle = o.fg;
    const fs = Math.round(capH * 0.55);
    g.font = `700 ${fs}px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let text = o.caption;
    while (g.measureText(text).width > qrPx * 0.94 && text.length > 1) text = text.slice(0, -1);
    if (text !== o.caption) text = text.slice(0, -1) + '…';
    g.fillText(text, qrPx / 2, qrPx + capH * 0.38);
  }
  return { canvas: c, qr };
}
function isFinderModule(x, y, size) { return (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7); }
function roundRect(g, x, y, w, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export function buildSVG(o, logoDataUrl) {
  const qr = encodeQR(o.content, { ecl: o.logo ? 'H' : o.ecl });
  const n = qr.size + o.margin * 2;
  const capH = o.caption ? n * 0.12 * (o.captionScale || 1) : 0;
  let path = '';
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.modules[y][x]) path += `M${x + o.margin} ${y + o.margin}h1v1h-1z`;
  let extra = '';
  if (o.logo && logoDataUrl) {
    const lw = n * o.logoScale, lh = lw * o.logo.height / o.logo.width, pad = 0.8;
    extra += `<rect x="${n / 2 - lw / 2 - pad}" y="${n / 2 - lh / 2 - pad}" width="${lw + pad * 2}" height="${lh + pad * 2}" rx="1.2" fill="${o.bg}"/><image href="${logoDataUrl}" x="${n / 2 - lw / 2}" y="${n / 2 - lh / 2}" width="${lw}" height="${lh}"/>`;
  }
  if (o.caption) extra += `<text x="${n / 2}" y="${n + capH * 0.38}" font-size="${capH * 0.55}" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="${o.fg}" font-family="PingFang TC, Noto Sans TC, Microsoft JhengHei, sans-serif">${o.caption.replace(/[<&>]/g, m => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[m]))}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n + capH}" width="${o.size}" height="${Math.round(o.size * (n + capH) / n)}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${o.bg}"/><path d="${path}" fill="${o.fg}"/>${extra}</svg>`;
}

async function verifyDecode(canvas, expected) {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    const r = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(canvas);
    return r.some(x => x.rawValue === expected);
  } catch { return null; }
}

export function render(root, t) {
  const d = { url: 'https://', text: '', asPage: true, ssid: '', pass: '', enc: 'WPA', hidden: false, email: '', subject: '', body: '', name: '', org: '', title: '', tel: '', web: '' };
  const o = { type: 'url', fg: '#111111', bg: '#ffffff', size: 1024, margin: 4, ecl: 'M', logo: null, logoScale: 0.2, logoDataUrl: null, caption: '', dots: false };

  root.append(toolHeader(t, { extra: '製作網址、文字、Wi-Fi、名片、Email 的 QR Code，可改顏色、加 Logo 與標題，也能從 Excel／CSV 清單一次產生上百個。' }));

  const preview = h('div', { class: 'preview', style: { minHeight: '280px', background: 'var(--surface-2)' } });
  const info = h('div', { class: 'muted', style: { fontSize: '.85rem', marginTop: '8px' } });
  const checks = h('div');
  let current = null;
  let tmr;
  const update = () => { clearTimeout(tmr); tmr = setTimeout(doUpdate, 120); };
  async function doUpdate() {
    o.content = buildContent(o.type, d);
    preview.innerHTML = ''; checks.innerHTML = '';
    if (!o.content || o.content === 'https://') { preview.append(h('p', { class: 'muted' }, '輸入內容後會即時預覽')); current = null; info.textContent = ''; return; }
    try {
      const { canvas, qr } = drawQR(o);
      current = canvas;
      canvas.style.maxWidth = '320px'; canvas.style.width = '100%'; canvas.style.height = 'auto';
      preview.append(canvas);
      info.textContent = `版本 ${qr.version}（${qr.size}×${qr.size} 格）・容錯等級 ${qr.ecl}・${o.content.length} 個字元`;
      for (const [lvl, msg] of readability(o)) checks.append(h('div', { class: 'note ' + lvl }, msg));
      const ok = await verifyDecode(canvas, o.content);
      if (ok === true) checks.append(h('div', { class: 'note ok' }, '✓ 已用瀏覽器內建掃描器實際辨識成功'));
      else if (ok === false) checks.append(h('div', { class: 'note danger' }, '✗ 瀏覽器內建掃描器無法辨識，請調整顏色或縮小 Logo'));
      else if (!readability(o).length) checks.append(h('div', { class: 'note ok' }, '✓ 顏色對比與留白檢查通過（建議下載後仍用手機實際掃一次）'));
    } catch (e) { preview.append(h('p', { class: 'note danger' }, e.message)); current = null; }
  }

  const inp = (key, attrs = {}) => h('input', { type: 'text', value: d[key], ...attrs, oninput: e => { d[key] = e.target.value; update(); } });
  const forms = {
    url: h('div', { class: 'fields' }, field('網址', inp('url', { type: 'url', placeholder: 'https://' }), { wide: true })),
    text: h('div', {},
      h('div', { class: 'fields' }, field('文字內容', h('textarea', { placeholder: '第一行：作品名稱\n第二行起：作者、材質、尺寸\n（空一行）\n創作理念…', oninput: e => { d.text = e.target.value; update(); } }), { wide: true, hint: '格式建議：第一行標題，接著作者等資訊，空一行後寫內文，說明頁會自動排版。' })),
      checkbox('轉成說明頁連結（建議：iPhone 掃描才會顯示文字，不會變成搜尋）', d.asPage, v => { d.asPage = v; update(); }),
      h('p', { class: 'muted', style: { fontSize: '.82rem', margin: '4px 0 0' } }, '文字仍然存在 QR Code 裡，本站不保存任何資料；掃描時需要網路。取消勾選則為純文字（不用網路，但 iPhone 相機會當成搜尋）。'),
      h('button', { type: 'button', class: 'btn small', style: { marginTop: '8px' }, onclick: () => { if (!d.text.trim()) return toast('請先輸入文字', 'err'); window.open(textToPageUrl(d.text), '_blank', 'noopener'); } }, '預覽說明頁 ↗')),
    wifi: h('div', { class: 'fields' }, field('網路名稱（SSID）', inp('ssid')), field('密碼', inp('pass')),
      field('加密方式', select([['WPA', 'WPA／WPA2／WPA3'], ['WEP', 'WEP'], ['nopass', '無密碼']], d.enc, v => { d.enc = v; update(); })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('隱藏的網路', false, v => { d.hidden = v; update(); }))),
    email: h('div', { class: 'fields' }, field('收件者 Email', inp('email', { type: 'email' })), field('主旨', inp('subject')), field('內容', inp('body'), { wide: true })),
    vcard: h('div', { class: 'fields' }, field('姓名', inp('name')), field('單位', inp('org')), field('職稱', inp('title')), field('電話', inp('tel', { type: 'tel' })), field('Email', inp('email', { type: 'email' })), field('網站', inp('web'))),
  };
  const formBox = h('div', { style: { marginTop: '12px' } }, forms.url);

  const logoInfo = h('small', { class: 'muted' }, '');
  const logoInput = h('input', { type: 'file', accept: 'image/*', onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      if (o.logo) o.logo.close();
      o.logo = await decodeImage(f);
      o.logoDataUrl = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
      logoInfo.textContent = 'Logo 會強制使用最高容錯等級 H';
      update();
    } catch (err) { toast(err.message, 'err'); }
  } });

  const single = h('div', { class: 'layout-2' },
    h('div', { class: 'panel' },
      h('h3', {}, '內容'),
      segmented([['url', '網址'], ['text', '文字'], ['wifi', 'Wi-Fi'], ['vcard', '聯絡資訊'], ['email', 'Email']], o.type, v => { o.type = v; formBox.innerHTML = ''; formBox.append(forms[v]); update(); }),
      formBox,
      h('h3', { style: { marginTop: '18px' } }, '樣式'),
      h('div', { class: 'fields' },
        field('前景色', h('input', { type: 'color', value: o.fg, oninput: e => { o.fg = e.target.value; update(); } })),
        field('背景色', h('input', { type: 'color', value: o.bg, oninput: e => { o.bg = e.target.value; update(); } })),
        field('輸出尺寸（px）', select([[512, '512'], [1024, '1024（建議）'], [2048, '2048（海報列印）'], [4096, '4096']], o.size, v => { o.size = +v; update(); })),
        field('容錯等級', select([['L', 'L 低（7%）'], ['M', 'M 標準（15%）'], ['Q', 'Q 較高（25%）'], ['H', 'H 最高（30%）']], o.ecl, v => { o.ecl = v; update(); })),
        h('div', { class: 'field' }, h('span', {}, '留白（格）'), rangeInput(o.margin, 0, 10, 1, v => { o.margin = v; update(); })),
        h('div', { class: 'field' }, h('span', {}, '圖案'), checkbox('圓點風格', o.dots, v => { o.dots = v; update(); })),
        field('下方標題（選填）', h('input', { type: 'text', placeholder: '例如：掃我填表單', oninput: e => { o.caption = e.target.value; update(); } }), { wide: true }),
        h('label', { class: 'field' }, h('span', {}, '中央 Logo（選填）'), logoInput, logoInfo),
        h('div', { class: 'field' }, h('span', {}, 'Logo 大小'), rangeInput(o.logoScale, 0.1, 0.3, 0.01, v => { o.logoScale = v; update(); }, v => Math.round(v * 100) + '%'),
          h('button', { type: 'button', class: 'btn small', onclick: () => { if (o.logo) o.logo.close(); o.logo = null; o.logoDataUrl = null; logoInput.value = ''; logoInfo.textContent = ''; update(); } }, '移除 Logo')))),
    h('div', { class: 'panel' }, h('h3', {}, '預覽'), preview, info, checks,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: async () => { if (!current) return toast('請先輸入內容', 'err'); saveAsFile(await canvasToBlob(current, 'image/png'), 'qrcode.png'); } }, '儲存 PNG…'),
        h('button', { class: 'btn', onclick: () => { if (!current) return toast('請先輸入內容', 'err'); saveAsFile(new Blob([buildSVG(o, o.logoDataUrl)], { type: 'image/svg+xml' }), 'qrcode.svg'); } }, '儲存 SVG（向量）…'))));

  // 批次
  let rows = [], header = [], colContent = 0, colCaption = -1, colName = -1, batchFmt = 'png', batchAsPage = true;
  const tableBox = h('div');
  const batchStatus = h('div', { class: 'muted' });
  const renderTable = () => {
    tableBox.innerHTML = '';
    if (!rows.length) return;
    const opts = [[-1, '（不使用）'], ...header.map((x, i) => [i, `${String.fromCharCode(65 + i)} 欄：${x || '(空白)'}`])];
    tableBox.append(h('div', { class: 'fields' },
      field('QR Code 內容欄位', select(opts.slice(1), colContent, v => { colContent = +v; renderTable(); })),
      field('下方標題欄位', select(opts, colCaption, v => { colCaption = +v; renderTable(); })),
      field('檔名欄位', select(opts, colName, v => { colName = +v; renderTable(); })),
      field('格式', select([['png', 'PNG'], ['svg', 'SVG']], batchFmt, v => { batchFmt = v; }))));
    const tbl = h('table', { class: 'simple', style: { marginTop: '10px' } }, h('tr', {}, h('th', {}, '#'), h('th', {}, '內容'), h('th', {}, '標題'), h('th', {}, '檔名')));
    rows.slice(0, 8).forEach((r, i) => tbl.append(h('tr', {}, h('td', {}, i + 1), h('td', {}, String(r[colContent] ?? '').slice(0, 50)), h('td', {}, colCaption >= 0 ? r[colCaption] : ''), h('td', {}, colName >= 0 ? r[colName] : `qr_${String(i + 1).padStart(3, '0')}`))));
    tableBox.append(h('div', { style: { overflowX: 'auto' } }, tbl), h('p', { class: 'muted' }, `共 ${rows.length} 筆${rows.length > 8 ? '，只顯示前 8 筆' : ''}。樣式（顏色、Logo、尺寸）使用上方設定。`));
  };
  const hasHeader = h('input', { type: 'checkbox', checked: true, onchange: () => loadRows(lastRaw) });
  let lastRaw = [];
  function loadRows(raw) {
    lastRaw = raw;
    if (!raw.length) { rows = []; renderTable(); return; }
    const width = Math.max(...raw.map(r => r.length));
    header = hasHeader.checked ? Array.from({ length: width }, (_, i) => raw[0][i] || '') : Array.from({ length: width }, (_, i) => `第${i + 1}欄`);
    rows = (hasHeader.checked ? raw.slice(1) : raw).filter(r => String(r[0] ?? '').trim() || r.some(Boolean));
    colContent = Math.max(0, header.findIndex(x => /網址|url|內容|link|連結/i.test(x)));
    colCaption = header.findIndex(x => /標題|名稱|title|caption|姓名|作品/i.test(x));
    colName = header.findIndex(x => /檔名|file|編號|座號/i.test(x));
    renderTable();
  }
  const genBtn = h('button', { class: 'btn primary', onclick: async () => {
    if (!rows.length) return toast('請先匯入清單', 'err');
    genBtn.disabled = true;
    try {
      const JSZip = await getJSZip();
      const zip = new JSZip();
      const used = new Set();
      let okCount = 0; const errs = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        let content = String(r[colContent] ?? '').trim();
        if (content && batchAsPage && !/^[a-z][\w+.-]*:/i.test(content)) content = textToPageUrl(content);
        if (!content) { errs.push(`第 ${i + 1} 筆內容空白`); continue; }
        const oo = { ...o, content, caption: colCaption >= 0 ? String(r[colCaption] ?? '') : o.caption };
        let base = sanitizeName(colName >= 0 && r[colName] ? r[colName] : `qr_${String(i + 1).padStart(3, '0')}`);
        let nm = base, k = 1; while (used.has(nm)) nm = `${base}_${++k}`; used.add(nm);
        try {
          if (batchFmt === 'svg') zip.file(nm + '.svg', buildSVG(oo, o.logoDataUrl));
          else { const { canvas } = drawQR(oo); zip.file(nm + '.png', await canvasToBlob(canvas, 'image/png'), { compression: 'STORE' }); releaseCanvas(canvas); }
          okCount++;
        } catch (e) { errs.push(`第 ${i + 1} 筆：${e.message}`); }
        if (i % 10 === 0) { batchStatus.textContent = `產生中 ${i + 1}／${rows.length}`; await new Promise(r => setTimeout(r)); }
      }
      if (errs.length) zip.file('_錯誤清單.txt', errs.join('\r\n'));
      const blob = await zip.generateAsync({ type: 'blob' });
      await saveAsFile(blob, 'QRCode批次.zip');
      batchStatus.textContent = `完成：成功 ${okCount} 個` + (errs.length ? `，${errs.length} 筆有問題（見 ZIP 內的錯誤清單）` : '') + `・${formatBytes(blob.size)}`;
    } catch (e) { toast(e.message, 'err'); }
    genBtn.disabled = false;
  } }, '批次產生並儲存 ZIP…');
  const template = () => saveAsFile(new Blob(['﻿網址,標題,檔名\r\nhttps://www.example.com/work01,作品 01 王小明,01_王小明\r\nhttps://www.example.com/work02,作品 02 林小華,02_林小華\r\n'], { type: 'text/csv' }), 'QRCode批次範本.csv');

  const batchPanel = h('div', { class: 'panel' },
    h('h3', {}, '批次生成（Excel／CSV 清單）'),
    h('p', { class: 'muted' }, '適合展覽作品、教室、設備標籤。每一列產生一個 QR Code，可指定下方標題與檔名。清單只在本機讀取。'),
    h('div', { class: 'row' },
      h('label', { class: 'btn' }, '選擇 Excel／CSV 檔', h('input', { type: 'file', class: 'hidden', accept: '.csv,.txt,.xlsx', onchange: async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try { loadRows(await readTableFile(f)); } catch (err) { toast(err.message, 'err'); }
      } })),
      h('button', { class: 'btn', type: 'button', onclick: template }, '下載範本 CSV'),
      h('label', { class: 'check' }, hasHeader, '第一列是欄位名稱'),
      checkbox('文字內容轉成說明頁連結（iPhone 適用）', batchAsPage, v => { batchAsPage = v; })),
    tableBox,
    h('div', { class: 'actions' }, genBtn), batchStatus);

  root.append(single, batchPanel);
  update();
}
