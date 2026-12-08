// QR Code 辨識：上傳／貼上圖片或用相機掃描，全部在本機解碼
import { h, toolHeader, toast } from '../core/ui.js';
import { decodeImage, makeCanvas, releaseCanvas, IMAGE_ACCEPT } from '../core/image.js';
import { loadScript } from '../core/loader.js';

const getJsQR = () => loadScript('vendor/jsQR.js', 'jsQR');
let detector = null;
async function nativeDetector() {
  if (detector !== null) return detector;
  detector = false;
  try {
    if ('BarcodeDetector' in window) {
      const f = await window.BarcodeDetector.getSupportedFormats();
      if (f.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    }
  } catch { detector = false; }
  return detector;
}

// 從畫布解碼：先用瀏覽器內建，失敗再用 jsQR（多種尺寸、反白也試）
async function decodeCanvas(c, { thorough = true } = {}) {
  const nd = await nativeDetector();
  if (nd) { try { const r = await nd.detect(c); if (r.length) return r.map(x => x.rawValue); } catch {} }
  const jsQR = await getJsQR();
  const sizes = thorough ? [1600, 1000, 2400, 700] : [Math.max(c.width, c.height)];
  for (const m of sizes) {
    const k = Math.min(1, m / Math.max(c.width, c.height));
    if (thorough && k === 1 && m !== sizes[0] && Math.max(c.width, c.height) <= m) continue;
    const t = k === 1 ? c : makeCanvas(Math.round(c.width * k), Math.round(c.height * k));
    if (t !== c) t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
    const d = t.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, t.width, t.height);
    const r = jsQR(d.data, d.width, d.height, { inversionAttempts: thorough ? 'attemptBoth' : 'dontInvert' });
    if (t !== c) releaseCanvas(t);
    if (r && r.data) return [r.data];
  }
  return [];
}

// 判斷內容類型
function describe(text) {
  const t = text.trim();
  if (/^TWQRP:\/\//i.test(t)) return { kind: 'twqr', label: '台灣 Pay／銀行共通 QR Code（轉帳或付款）' };
  if (/^https?:\/\//i.test(t)) {
    let u; try { u = new URL(t); } catch { return { kind: 'text', label: '文字' }; }
    const m = /^https:\/\/hsnuschool\.github\.io\/t\/#b\.([A-Za-z0-9_-]+)/.exec(t);
    if (m) { try { const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')); return { kind: 'card', label: '附中百寶箱文字說明頁', inner: new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))) }; } catch {} }
    return { kind: 'url', label: '網址', host: u.hostname, http: u.protocol === 'http:' };
  }
  if (/^WIFI:/i.test(t)) {
    const get = k => { const m = new RegExp(`[;:]${k}:((?:\\\\.|[^;])*)`, 'i').exec(t); return m ? m[1].replace(/\\(.)/g, '$1') : ''; };
    return { kind: 'wifi', label: 'Wi-Fi 連線資訊', ssid: get('S'), pass: get('P'), type: get('T') };
  }
  if (/^BEGIN:VCARD/i.test(t)) return { kind: 'vcard', label: '電子名片' };
  if (/^mailto:/i.test(t)) return { kind: 'mail', label: 'Email' };
  if (/^tel:/i.test(t)) return { kind: 'tel', label: '電話' };
  if (/^smsto?:/i.test(t)) return { kind: 'sms', label: '簡訊' };
  return { kind: 'text', label: '文字' };
}

const add = (el, ...kids) => el.append(...kids.filter(k => k != null && k !== false));

export function render(root, t) {
  root.append(toolHeader(t, { extra: '別人傳來的 QR Code 圖片、截圖、相片，或用相機直接掃，都能在這裡看到裡面的內容。辨識在你的裝置上完成，圖片不會上傳。' }));

  const results = h('div', { class: 'qr-results' });
  const status = h('p', { class: 'muted', style: { fontSize: '.9rem' } });
  const thumb = h('div', { class: 'qr-thumb hidden' });

  const copyBtn = text => h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(text); toast('已複製'); } catch { toast('無法複製，請手動選取', 'err'); } } }, '複製');
  function showResults(list, source) {
    results.innerHTML = '';
    if (!list.length) {
      status.textContent = '';
      results.append(h('div', { class: 'result err' },
        h('b', {}, '找不到 QR Code'),
        h('ul', { class: 'muted', style: { fontSize: '.88rem', margin: '6px 0 0', paddingLeft: '1.2em' } },
          h('li', {}, '請確認 QR Code 完整、沒有被切掉，四個角的方塊都要在畫面裡'),
          h('li', {}, '照片太小或模糊時，可以先用「圖片裁切」只留下 QR Code 再試'),
          h('li', {}, '螢幕上的 QR Code 可以直接截圖，比拍照清楚'))));
      return;
    }
    status.textContent = `找到 ${list.length} 個 QR Code${source ? '（' + source + '）' : ''}`;
    for (const text of list) {
      const d = describe(text);
      const card = h('div', { class: 'result qr-result' }, h('div', { class: 'muted', style: { fontSize: '.8rem', fontWeight: 700 } }, d.label));
      const raw = h('pre', { class: 'qr-raw' }, text);
      if (d.kind === 'url') {
        add(card, h('div', { class: 'qr-host' }, '網域：', h('b', {}, d.host)),
          d.http ? h('p', { class: 'warn-text' }, '⚠ 這是沒有加密的 http 網址，請小心輸入任何資料。') : null,
          raw,
          h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '開啟前請先看清楚網域是不是你預期的網站，假冒的 QR Code 常用相似的網址騙人登入或付款。'),
          h('div', { class: 'row' }, h('a', { class: 'btn primary', href: text, target: '_blank', rel: 'noopener noreferrer' }, '開啟連結 ↗'), copyBtn(text)));
      } else if (d.kind === 'twqr') {
        let shown = text; try { shown = decodeURIComponent(text); } catch {}
        add(card, h('pre', { class: 'qr-raw' }, shown),
          h('div', { class: 'qr-steps' },
            h('b', {}, '這是銀行轉帳／付款碼，本站只能讀出內容，不能轉帳。要轉帳請這樣做：'),
            h('ol', {},
              h('li', {}, '把這張 QR Code 圖片存到手機相簿（LINE 收到的圖可長按「儲存」，或直接截圖）。'),
              h('li', {}, '打開你的銀行 App 或「台灣 Pay」，點「掃描 QR Code」。'),
              h('li', {}, '掃描畫面上通常有「相簿」「圖片」或「從照片讀取」的按鈕，選剛剛那張圖。'),
              h('li', {}, '轉帳前務必核對收款銀行、帳號、戶名和金額。'))),
          h('p', { class: 'warn-text' }, '⚠ 陌生人傳來的轉帳 QR Code 要特別小心，詐騙常用「掃碼退款」「掃碼領獎」的說法。'),
          h('div', { class: 'row' }, copyBtn(text)));
      } else if (d.kind === 'card') {
        add(card, h('pre', { class: 'qr-raw', style: { whiteSpace: 'pre-wrap' } }, d.inner), h('div', { class: 'row' }, copyBtn(d.inner), h('a', { class: 'btn', href: text, target: '_blank', rel: 'noopener' }, '開啟說明頁 ↗')));
      } else if (d.kind === 'wifi') {
        add(card, h('div', { class: 'kv' },
          h('div', {}, '網路名稱'), h('b', {}, d.ssid || '（未提供）'),
          h('div', {}, '密碼'), h('b', {}, d.pass || '（無密碼）'),
          h('div', {}, '加密'), h('span', {}, d.type || '—')),
          h('div', { class: 'row', style: { marginTop: '8px' } }, d.pass ? copyBtn(d.pass) : null),
          h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '可複製密碼後到手機的 Wi-Fi 設定連線。'));
      } else {
        add(card, raw, h('div', { class: 'row' }, copyBtn(text),
          ['mail', 'tel', 'sms'].includes(d.kind) ? h('a', { class: 'btn', href: text }, '開啟') : null));
      }
      results.append(card);
    }
  }

  async function scanFile(f) {
    if (!f) return;
    stopCamera();
    status.textContent = '辨識中…'; results.innerHTML = '';
    try {
      const im = await decodeImage(f);
      const c = makeCanvas(im.width, im.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im.source, 0, 0);
      im.close();
      thumb.innerHTML = ''; const tc = makeCanvas(Math.min(c.width, 360), Math.round(c.height * Math.min(1, 360 / c.width)));
      tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height); thumb.append(tc); thumb.classList.remove('hidden');
      const list = await decodeCanvas(c);
      releaseCanvas(c);
      showResults(list, f.name || '貼上的圖片');
    } catch (e) { status.textContent = ''; toast('無法讀取圖片：' + e.message, 'err'); }
  }

  // 相機
  const video = h('video', { playsinline: true, muted: true, class: 'qr-video' });
  const camBox = h('div', { class: 'qr-cam hidden' }, video, h('div', { class: 'qr-frame' }));
  let stream = null, timer = 0, busy = false;
  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { toast('這個瀏覽器不支援相機，請改用「選擇圖片」', 'err'); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
    } catch (e) { toast(e.name === 'NotAllowedError' ? '沒有相機權限，請在瀏覽器設定允許使用相機' : '無法開啟相機：' + e.message, 'err'); return; }
    video.srcObject = stream; video.setAttribute('playsinline', ''); await video.play().catch(() => {});
    camBox.classList.remove('hidden'); thumb.classList.add('hidden'); camBtn.textContent = '關閉相機';
    status.textContent = '把 QR Code 對準方框，會自動辨識'; results.innerHTML = '';
    const c = makeCanvas(640, 480);
    const tick = async () => {
      if (!stream) return;
      if (!busy && video.videoWidth) {
        busy = true;
        const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
        c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
        c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
        const list = await decodeCanvas(c, { thorough: false }).catch(() => []);
        busy = false;
        if (list.length) { navigator.vibrate?.(60); stopCamera(); showResults(list, '相機'); return; }
      }
      timer = setTimeout(tick, 160);
    };
    tick();
  }
  function stopCamera() {
    clearTimeout(timer);
    if (stream) { stream.getTracks().forEach(tr => tr.stop()); stream = null; }
    video.srcObject = null; camBox.classList.add('hidden'); camBtn.textContent = '用相機掃描';
  }
  const camBtn = h('button', { class: 'btn primary', onclick: () => (stream ? stopCamera() : startCamera()) }, '用相機掃描');
  const pick = h('input', { type: 'file', accept: IMAGE_ACCEPT, class: 'hidden', onchange: e => { scanFile(e.target.files[0]); e.target.value = ''; } });

  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click(), onkeydown: e => { if (e.key === 'Enter') pick.click(); } },
    h('b', {}, '選擇或拖曳 QR Code 圖片'), h('small', {}, '截圖、LINE 收到的圖片、相片都可以；電腦上也可以直接 Ctrl＋V 貼上'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); scanFile(e.dataTransfer.files[0]); });
  const onPaste = e => {
    if (!root.isConnected) { window.removeEventListener('paste', onPaste); return; }
    const it = [...(e.clipboardData?.items || [])].find(x => x.type.startsWith('image/'));
    if (it) { e.preventDefault(); scanFile(it.getAsFile()); }
  };
  window.addEventListener('paste', onPaste);
  const onHash = () => setTimeout(() => { if (!root.isConnected) { stopCamera(); window.removeEventListener('hashchange', onHash); } }, 0);
  window.addEventListener('hashchange', onHash);

  root.append(h('div', { class: 'layout-2' },
    h('div', { class: 'panel' }, drop, h('div', { class: 'row', style: { marginTop: '12px' } }, camBtn), camBox, thumb,
      h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '12px' } }, '手機上收到 QR Code 圖片，自己的相機掃不到時：先存成圖片或截圖，再用上面的「選擇圖片」。')),
    h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '辨識結果'), status, results)));
}
