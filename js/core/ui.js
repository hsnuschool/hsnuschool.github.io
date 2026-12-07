// 共用 DOM 與介面小工具
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(msg, type = '') {
  const box = document.getElementById('toasts');
  const t = h('div', { class: 'toast ' + type, role: 'status' }, msg);
  box.append(t);
  setTimeout(() => t.remove(), type === 'err' ? 6000 : 3200);
}

export function formatBytes(n) {
  if (n == null || isNaN(n)) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 / 1024).toFixed(2) + ' MB';
  return (n / 1024 ** 3).toFixed(2) + ' GB';
}

export function savedPercent(before, after) {
  if (!before) return '';
  const p = (1 - after / before) * 100;
  return p >= 0 ? `節省 ${p.toFixed(1)}%` : `增加 ${(-p).toFixed(1)}%`;
}

// 一般網站用 <a download>；在 Claude 發布的頁面內改用平台提供的下載功能
let dlNs;
async function platformDownloads() {
  if (!(window.claude && typeof window.claude.use === 'function')) return null;
  if (dlNs === undefined) dlNs = await window.claude.use('downloads').catch(() => null);
  return dlNs;
}
export async function downloadBlob(blob, name) {
  const ns = await platformDownloads();
  if (ns) {
    try { await ns.save({ filename: name, data: blob }); }
    catch (e) {
      if (e && e.code === 'declined') return;
      if (e && e.code === 'rejected_extension') toast('此環境不支援下載這種檔案格式', 'err');
      else if (e && e.code === 'host_unavailable') toast('這個 App 無法儲存檔案，請改用瀏覽器開啟', 'err');
      else toast('下載失敗：' + ((e && e.message) || e), 'err');
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function splitName(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? [name.slice(0, i), name.slice(i + 1)] : [name, ''];
}

export function sanitizeName(s) {
  return String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim() || 'file';
}

// 欄位產生器
export function field(label, input, opts = {}) {
  return h('label', { class: 'field' + (opts.wide ? ' wide' : '') }, h('span', {}, label), input, opts.hint ? h('small', { class: 'muted' }, opts.hint) : null);
}
export function select(options, value, onchange) {
  const s = h('select', { onchange: e => onchange && onchange(e.target.value) });
  for (const o of options) {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    s.append(h('option', { value: v, selected: String(v) === String(value) }, t));
  }
  return s;
}
export function numberInput(value, attrs = {}, oninput) {
  return h('input', { type: 'number', value, inputmode: 'decimal', ...attrs, oninput: e => oninput && oninput(parseFloat(e.target.value)) });
}
export function checkbox(label, checked, onchange) {
  return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked, onchange: e => onchange(e.target.checked) }), label);
}
export function segmented(options, value, onchange) {
  const wrap = h('div', { class: 'seg', role: 'group' });
  const render = v => {
    wrap.innerHTML = '';
    for (const [val, text] of options) {
      wrap.append(h('button', { type: 'button', 'aria-pressed': String(val === v), onclick: () => { render(val); onchange(val); } }, text));
    }
  };
  render(value);
  return wrap;
}
export function rangeInput(value, min, max, step, oninput, fmt = v => v) {
  const out = h('span', { class: 'muted' }, fmt(value));
  const r = h('input', { type: 'range', min, max, step, value, oninput: e => { const v = parseFloat(e.target.value); out.textContent = fmt(v); oninput(v); } });
  return h('div', {}, r, out);
}

export function localBadge(net = false, text) {
  if (text && !net) return h('span', { class: 'local-badge school' }, h('span', { html: '<svg class="i" viewBox="0 0 24 24"><path d="M3 9l9-5 9 5-9 5z"/><path d="M7 11.5V16c0 1.5 2.2 3 5 3s5-1.5 5-3v-4.5"/></svg>', style: { display: 'inline-flex' } }), text);
  const ic = net ? '<svg class="i" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>' : '<svg class="i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  return h('span', { class: 'local-badge' + (net ? ' net' : '') }, h('span', { html: ic, style: { display: 'inline-flex' } }), text || (net ? '需連網載入程式，檔案仍在本機處理' : '檔案只在你的裝置上處理，不會上傳'));
}

export function nextFrame() { return new Promise(r => setTimeout(r, 0)); }

export function toolHeader(t, { net = false, badgeText, extra } = {}) {
  return h('div', { class: 'tool-head' },
    h('div', {}, h('h1', {}, t.title), h('p', {}, extra || t.desc)),
    localBadge(net, badgeText));
}

// ── 另存新檔／存到資料夾／分享到相簿 ──
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();
export const canPickFile = !inFrame && typeof window.showSaveFilePicker === 'function';
export const canPickFolder = !inFrame && typeof window.showDirectoryPicker === 'function';
const MIME_BY_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain', srt: 'text/plain', vtt: 'text/vtt', csv: 'text/csv',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

// 讓使用者自己選擇存放位置與檔名（Chrome／Edge 電腦版）；不支援時改用一般下載
// data 可以是 Blob，或回傳 Blob 的函式（先讓使用者選位置，再產生檔案，避免等太久瀏覽器拒絕開視窗）
export async function saveAsFile(data, name) {
  const get = async () => (typeof data === 'function' ? await data() : data);
  if (!canPickFile) return downloadBlob(await get(), name);
  const ext = (name.split('.').pop() || '').toLowerCase();
  let handle;
  try {
    const type = MIME_BY_EXT[ext] || 'application/octet-stream';
    handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase() + ' 檔案', accept: { [type]: ['.' + ext] } }] });
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    return downloadBlob(await get(), name);
  }
  try {
    const blob = await get();
    const w = await handle.createWritable();
    await w.write(blob); await w.close();
    toast('已儲存：' + handle.name);
  } catch (e) { toast('儲存失敗：' + ((e && e.message) || e), 'err'); }
}

// 一次存到使用者選的資料夾（不必解壓縮 ZIP）
export async function saveAllToFolder(outputs) {
  let dir;
  try { dir = await window.showDirectoryPicker({ mode: 'readwrite' }); }
  catch (e) { if (e && e.name !== 'AbortError') toast('無法開啟資料夾：' + e.message, 'err'); return; }
  let n = 0;
  const used = new Set();
  for (const out of outputs) {
    let name = out.name, k = 1;
    while (used.has(name)) { const [b, e] = splitName(out.name); name = `${b} (${++k})${e ? '.' + e : ''}`; }
    used.add(name);
    try { const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(out.blob); await w.close(); n++; }
    catch (e) { console.error(e); }
  }
  toast(`已存入「${dir.name}」資料夾：${n} 個檔案`);
}

// 手機：叫出系統分享選單（可「儲存影像」到相簿、存到雲端或傳給別人）
export function canShareFiles(outputs) {
  try {
    if (!navigator.canShare || !outputs.length || outputs.length > 20) return false;
    const files = outputs.map(o => new File([o.blob], o.name, { type: MIME_BY_EXT[(o.name.split('.').pop() || '').toLowerCase()] || o.blob.type }));
    return navigator.canShare({ files });
  } catch { return false; }
}
export async function shareFiles(outputs) {
  const files = outputs.map(o => new File([o.blob], o.name, { type: MIME_BY_EXT[(o.name.split('.').pop() || '').toLowerCase()] || o.blob.type }));
  try { await navigator.share({ files }); }
  catch (e) { if (e && e.name !== 'AbortError') toast('分享失敗，請改用下載', 'err'); }
}
