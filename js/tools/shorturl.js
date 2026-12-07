// 短網址：不需要伺服器或資料庫。
// 每個短網址是儲存庫裡的一個轉址頁（代碼/index.html），由管理者用自己的 GitHub 權杖建立；
// 權杖只存在管理者自己的瀏覽器，不寫在程式碼裡。訪客只能使用短網址，無法建立。
import { h, toolHeader, field, toast, checkbox, saveAsFile, select } from '../core/ui.js';
import { drawQR, buildSVG } from './qrcode.js';
import { canvasToBlob } from '../core/image.js';
import { readTableFile } from '../core/table-import.js';

// 學校帳號登入的短網址後台（Google Apps Script 網頁應用程式網址）。設定完成後貼在這裡。
export const SCHOOL_APP_URL = (window.HSNU_CONFIG && window.HSNU_CONFIG.SCHOOL_APP_URL) || '';

const RESERVED = new Set(['apps-script', 'config', 'config.js', 'forms', 'map', 'css', 'js', 'vendor', 'tests', 'index', 'index.html', 'readme', 'readme.md', '404', '404.html', 'links', 'links.json', 'admin', 'api', 'assets', 'about', 'favicon.ico', 'robots.txt', 'build-version.py', 'license', 't']);
const SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|reurl\.cc|ppt\.cc|goo\.gl|t\.co|is\.gd|cutt\.ly|lihi\d?\.(cc|com)|rebrand\.ly|ow\.ly|shorturl\.at|s\.id)$/i;

const store = {
  get: k => { try { return sessionStorage.getItem('hsnu-' + k) || localStorage.getItem('hsnu-' + k) || ''; } catch { return ''; } },
  set: (k, v, remember) => { try { sessionStorage.setItem('hsnu-' + k, v); if (remember) localStorage.setItem('hsnu-' + k, v); else localStorage.removeItem('hsnu-' + k); } catch { } },
  clear: k => { try { sessionStorage.removeItem('hsnu-' + k); localStorage.removeItem('hsnu-' + k); } catch { } },
};

const b64 = str => { const bytes = new TextEncoder().encode(str); let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
const escAttr = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

export function validateUrl(u) {
  let url;
  try { url = new URL(u.trim()); } catch { return '網址格式不正確，請包含 https://'; }
  if (!/^https?:$/.test(url.protocol)) return '只接受 http:// 或 https:// 開頭的網址';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname.includes('[')) return '不接受以 IP 位址表示的網址（常見於惡意連結）';
  if (SHORTENERS.test(url.hostname)) return '請貼上原始網址，不要再轉址其他短網址服務（避免隱藏真實目的地）';
  if (url.username || url.password) return '網址不可包含帳號密碼';
  return '';
}
export function validateCode(c) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(c)) return '代碼只能用小寫英文、數字與 -，最長 40 字，不可用 - 開頭';
  if (RESERVED.has(c)) return `「${c}」是網站保留字，請換一個`;
  return '';
}

export function redirectPage(code, url, title) {
  const u = escAttr(url), t = escAttr(title || url);
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${u}">
<link rel="canonical" href="${u}">
<title>${t}</title>
<style>body{font:16px/1.6 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;color:#0f2236;max-width:560px;margin:18vh auto;padding:0 20px}a{color:#1f7fd1;word-break:break-all}small{color:#5a6b7d}</style>
<script>location.replace(${JSON.stringify(url).replace(/</g, '\\u003c')});</script>
</head><body>
<p>正在前往：<br><a href="${u}">${u}</a></p>
<p><small>附中數位百寶箱短網址・代碼 ${escAttr(code)}・若沒有自動跳轉，請點上方連結。</small></p>
</body></html>
`;
}

function repoGuess() {
  const host = location.hostname;
  if (/\.github\.io$/i.test(host)) return { owner: host.split('.')[0], repo: host.toLowerCase(), base: location.origin };
  return { owner: 'hsnuschool', repo: 'hsnuschool.github.io', base: 'https://hsnuschool.github.io' };
}

export function render(root, t) {
  const cfg = repoGuess();
  let token = store.get('gh-token');
  let links = {}; let linksSha = null;

  root.append(toolHeader(t, { badgeText: '附中師生專用・限學校帳號登入', extra: '把長網址變成好記的短網址，例如 hsnuschool.github.io/form，適合表單、活動報名、作品集連結，也能直接做成 QR Code。' }));

  const api = async (path, opts = {}) => {
    const r = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/${path}`, {
      ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    });
    if (r.status === 401) throw new Error('管理金鑰無效或已過期，請重新取得');
    if (r.status === 403) throw new Error('管理金鑰權限不足：請確認 Contents 設為 Read and write，或到組織核准此金鑰');
    return r;
  };
  async function loadLinks() {
    const r = await api('contents/links.json');
    if (r.status === 404) { links = {}; linksSha = null; return; }
    if (!r.ok) throw new Error('讀取清單失敗（' + r.status + '）');
    const j = await r.json(); linksSha = j.sha; links = JSON.parse(unb64(j.content) || '{}');
  }
  async function saveLinks(msg) {
    const body = { message: msg, content: b64(JSON.stringify(links, null, 2) + '\n') };
    if (linksSha) body.sha = linksSha;
    const r = await api('contents/links.json', { method: 'PUT', body: JSON.stringify(body) });
    if (!r.ok) throw new Error('更新清單失敗（' + r.status + '）');
    linksSha = (await r.json()).content.sha;
  }
  async function getSha(path) {
    const r = await api('contents/' + path);
    return r.ok ? (await r.json()).sha : null;
  }
  async function createLink(code, url, title, overwrite = false) {
    const path = `${code}/index.html`;
    const sha = await getSha(path);
    if (sha && !overwrite) throw new Error(`代碼「${code}」已被使用`);
    const body = { message: `短網址 ${code} → ${url}`, content: b64(redirectPage(code, url, title)) };
    if (sha) body.sha = sha;
    const r = await api('contents/' + path, { method: 'PUT', body: JSON.stringify(body) });
    if (!r.ok) throw new Error('建立失敗（' + r.status + '）');
    links[code] = { url, title: title || '', created: new Date().toISOString().slice(0, 10) };
  }
  async function deleteLink(code) {
    const path = `${code}/index.html`;
    const sha = await getSha(path);
    if (sha) {
      const r = await api('contents/' + path, { method: 'DELETE', body: JSON.stringify({ message: `刪除短網址 ${code}`, sha }) });
      if (!r.ok) throw new Error('刪除失敗（' + r.status + '）');
    }
    delete links[code];
  }

  // ── 說明（一般師生） ──
  const host = cfg.base.replace(/^https?:\/\//, '');
  const publicInfo = h('div', { class: 'panel' },
    h('h3', {}, '短網址是什麼？'),
    h('p', {}, '把又長又難記的網址，變成短短一行，方便寫在黑板、海報或做成 QR Code。'),
    h('table', { class: 'simple', style: { margin: '6px 0 12px' } },
      h('tr', {}, h('th', { style: { width: '5em' } }, '原本'), h('td', { style: { wordBreak: 'break-all', color: 'var(--muted)' } }, 'https://docs.google.com/forms/d/e/1FAIpQLSf8x9K2mZ.../viewform?usp=sf_link')),
      h('tr', {}, h('th', {}, '變成'), h('td', {}, h('b', {}, host + '/form')))),
    SCHOOL_APP_URL
      ? h('div', {},
          h('a', { class: 'btn primary big', href: SCHOOL_APP_URL, target: '_blank', rel: 'noopener' }, '用學校帳號登入，建立短網址 ↗'),
          h('p', { class: 'muted', style: { fontSize: '.85rem', margin: '8px 0 0' } }, '限 @gs.hs.ntnu.edu.tw 學校帳號。會開啟 Google 的登入畫面，建立紀錄會保存供管理老師查核。'))
      : h('div', { class: 'note' }, h('b', {}, '學校帳號登入功能設定中。'), '目前請把「原本的長網址」和「想要的短代碼（英文或數字）」交給管理老師建立。'));

  // ── 管理者登入（收合，只有管理老師需要） ──
  const tokenIn = h('input', { type: 'password', placeholder: '貼上 github_pat_ 開頭的金鑰', autocomplete: 'off' });
  let remember = false;
  const loginPanel = h('details', { class: 'panel' },
    h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, SCHOOL_APP_URL ? '進階：用管理金鑰登入（一般請用上方學校帳號）' : '管理老師登入'),
    h('p', { class: 'muted', style: { marginTop: '12px' } }, '建立短網址需要一把「管理金鑰」，用來證明你是這個網站的管理者。金鑰只存在你這台裝置，不會寫在網站上，別人無法使用。'),
    h('div', { class: 'fields' }, field('管理金鑰', tokenIn, { wide: true })),
    checkbox('在這台電腦記住（學校公用電腦請勿勾選）', false, v => { remember = v; }),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: async () => {
      token = tokenIn.value.trim(); if (!token) return toast('請貼上管理金鑰', 'err');
      try { await loadLinks(); store.set('gh-token', token, remember); tokenIn.value = ''; showAdmin(); toast('已登入，可以建立短網址了'); }
      catch (e) { token = ''; toast(e.message.replace('權杖', '管理金鑰'), 'err'); }
    } }, '登入')),
    h('div', { class: 'note', style: { marginTop: '14px' } },
      h('b', {}, '第一次使用：取得管理金鑰（約 3 分鐘，一年做一次）'),
      h('ol', { style: { paddingLeft: '1.3em', margin: '8px 0 0' } },
        h('li', {}, '用電腦登入 GitHub，打開 ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, '建立金鑰頁面 ↗')),
        h('li', {}, 'Token name 填「短網址」，Expiration 選 1 年（366 days）'),
        h('li', {}, `Resource owner 選「${cfg.owner}」`),
        h('li', {}, `Repository access 選 Only select repositories，再選「${cfg.repo}」`),
        h('li', {}, 'Permissions → Repository permissions → 找到 Contents，改成 Read and write'),
        h('li', {}, '按最下方綠色 Generate token，複製出現的 github_pat_ 開頭文字，貼到上面的「管理金鑰」'),
        h('li', {}, `若畫面說需要核准：到 GitHub 的 ${cfg.owner} 組織 → Settings → Personal access tokens → Pending requests → 核准`))));

  // ── 管理介面 ──
  const adminBox = h('div');
  const codeIn = h('input', { type: 'text', placeholder: '例如 form、art2027', autocapitalize: 'off', spellcheck: 'false' });
  const urlIn = h('input', { type: 'url', placeholder: 'https://' });
  const titleIn = h('input', { type: 'text', placeholder: '選填，例如 美術班招生說明會報名表' });
  const resultBox = h('div');
  const listBox = h('div');

  function showResult(code) {
    const short = `${cfg.base}/${code}`;
    const o = { content: short, ecl: 'M', size: 1024, margin: 4, fg: '#0f2236', bg: '#ffffff', caption: '', logo: null, logoScale: .2 };
    const { canvas } = drawQR(o);
    canvas.style.width = '160px'; canvas.style.height = '160px'; canvas.style.borderRadius = '8px'; canvas.style.border = '1px solid var(--line)';
    resultBox.innerHTML = '';
    resultBox.append(h('div', { class: 'result' },
      h('div', { class: 'result-head' }, h('b', {}, '短網址已建立'), h('span', {}, '約 1 分鐘後生效')),
      h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px' } }, canvas,
        h('div', { style: { flex: 1 } },
          h('p', { style: { fontSize: '1.15rem', fontWeight: 700, wordBreak: 'break-all', margin: '0 0 8px' } }, short),
          h('div', { class: 'result-btns' },
            h('button', { class: 'btn primary', onclick: async () => { try { await navigator.clipboard.writeText(short); toast('已複製短網址'); } catch { toast(short); } } }, '複製短網址'),
            h('button', { class: 'btn', onclick: async () => saveAsFile(await canvasToBlob(canvas, 'image/png'), `QR_${code}.png`) }, '儲存 QR Code…'),
            h('button', { class: 'btn', onclick: () => saveAsFile(new Blob([buildSVG(o)], { type: 'image/svg+xml' }), `QR_${code}.svg`) }, '儲存 SVG…'))))));
  }

  function renderList(filter = '') {
    listBox.innerHTML = '';
    const entries = Object.entries(links).filter(([c, v]) => !filter || (c + v.url + (v.title || '')).toLowerCase().includes(filter.toLowerCase()))
      .sort((a, b) => (b[1].created || '').localeCompare(a[1].created || ''));
    if (!entries.length) { listBox.append(h('p', { class: 'empty' }, Object.keys(links).length ? '沒有符合的短網址' : '還沒有建立任何短網址')); return; }
    const tbl = h('table', { class: 'simple' }, h('tr', {}, h('th', {}, '短網址'), h('th', {}, '目的地'), h('th', {}, '建立日期'), h('th', {}, '')));
    for (const [c, v] of entries) {
      tbl.append(h('tr', {},
        h('td', {}, h('b', {}, '/' + c), v.title ? h('div', { class: 'muted', style: { fontSize: '.8rem' } }, v.title) : null),
        h('td', { style: { wordBreak: 'break-all', fontSize: '.82rem' } }, h('a', { href: v.url, target: '_blank', rel: 'noopener noreferrer' }, v.url)),
        h('td', { style: { whiteSpace: 'nowrap' } }, v.created || ''),
        h('td', { style: { whiteSpace: 'nowrap' } },
          h('button', { class: 'btn small', onclick: () => showResult(c) }, 'QR'), ' ',
          h('button', { class: 'btn small', onclick: () => { codeIn.value = c; urlIn.value = v.url; titleIn.value = v.title || ''; codeIn.scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('修改後按「建立／更新」即可覆蓋'); } }, '修改'), ' ',
          delBtn(c))));
    }
    listBox.append(h('div', { style: { overflowX: 'auto' } }, tbl));
  }
  function delBtn(c) {
    let armed = false;
    const b = h('button', { class: 'btn small danger', onclick: async () => {
      if (!armed) { armed = true; b.textContent = '確定刪除？'; setTimeout(() => { armed = false; b.textContent = '刪除'; }, 4000); return; }
      b.disabled = true;
      try { await deleteLink(c); await saveLinks(`刪除短網址 ${c}`); renderList(); toast(`已刪除 /${c}（約 1 分鐘後失效）`); }
      catch (e) { toast(e.message, 'err'); b.disabled = false; }
    } }, '刪除');
    return b;
  }

  const createBtn = h('button', { class: 'btn primary', onclick: async () => {
    const code = codeIn.value.trim().toLowerCase(), url = urlIn.value.trim(), title = titleIn.value.trim();
    const e1 = validateCode(code) || validateUrl(url); if (e1) return toast(e1, 'err');
    const exists = !!links[code];
    createBtn.disabled = true; createBtn.textContent = '建立中…';
    try {
      await createLink(code, url, title, exists);
      await saveLinks(`短網址 ${code}`);
      showResult(code); renderList(); codeIn.value = ''; urlIn.value = ''; titleIn.value = '';
    } catch (e) { toast(e.message, 'err'); }
    createBtn.disabled = false; createBtn.textContent = '建立／更新短網址';
  } }, '建立／更新短網址');

  const batchStatus = h('div', { class: 'muted', style: { marginTop: '8px' } });
  const batchInput = h('input', { type: 'file', class: 'hidden', accept: '.csv,.xlsx,.txt', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      let rows = await readTableFile(f);
      if (rows.length && !/^https?:/i.test(String(rows[0][1] || ''))) rows = rows.slice(1);
      const ok = [], bad = [];
      for (const [i, r] of rows.entries()) {
        const code = String(r[0] || '').trim().toLowerCase(), url = String(r[1] || '').trim(), title = String(r[2] || '').trim();
        const err = validateCode(code) || validateUrl(url) || (links[code] ? '代碼已存在' : '');
        if (err) bad.push(`第 ${i + 1} 筆（${code || '空白'}）：${err}`); else ok.push([code, url, title]);
      }
      let made = 0;
      for (let i = 0; i < ok.length; i++) {
        batchStatus.textContent = `建立中 ${i + 1}／${ok.length}…`;
        try { await createLink(...ok[i]); made++; } catch (err) { bad.push(`${ok[i][0]}：${err.message}`); }
      }
      if (made) await saveLinks(`批次建立 ${made} 個短網址`);
      renderList();
      batchStatus.textContent = `完成：成功 ${made} 筆` + (bad.length ? `；未建立：${bad.join('；')}` : '');
    } catch (err) { toast(err.message, 'err'); }
  } });

  function showAdmin() {
    loginPanel.classList.add('hidden');
    adminBox.innerHTML = '';
    const search = h('input', { type: 'search', placeholder: '搜尋短網址', oninput: e => renderList(e.target.value) });
    adminBox.append(
      h('div', { class: 'panel' },
        h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '建立短網址'),
          h('button', { class: 'btn small', onclick: () => { store.clear('gh-token'); token = ''; adminBox.innerHTML = ''; loginPanel.classList.remove('hidden'); toast('已登出'); } }, '登出管理模式')),
        h('div', { class: 'fields', style: { marginTop: '12px' } },
          h('label', { class: 'field' }, h('span', {}, '代碼'), h('div', { class: 'row', style: { flexWrap: 'nowrap', gap: '4px' } }, h('span', { class: 'muted', style: { whiteSpace: 'nowrap', fontSize: '.85rem' } }, cfg.base.replace(/^https?:\/\//, '') + '/'), codeIn)),
          field('原始網址（長網址）', urlIn, { wide: true }),
          field('說明（只有管理者看得到）', titleIn, { wide: true })),
        h('div', { class: 'actions' }, createBtn),
        h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '安全規則：只接受 http／https 網址；不接受 IP 位址、含帳密的網址或其他短網址服務，避免被拿來隱藏惡意連結。'),
        resultBox),
      h('div', { class: 'panel' },
        h('h3', {}, '批次建立'),
        h('p', { class: 'muted' }, 'CSV 或 Excel：A 欄代碼、B 欄網址、C 欄說明（選填）。已存在的代碼會略過。'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => batchInput.click() }, '選擇 CSV／Excel'), batchInput,
          h('button', { class: 'btn', onclick: () => saveAsFile(new Blob(['\ufeff代碼,網址,說明\r\nform,https://forms.gle/example,報名表\r\n'], { type: 'text/csv' }), '短網址範本.csv') }, '儲存範本 CSV…')),
        batchStatus),
      h('div', { class: 'panel' },
        h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '10px' } }, h('h3', { style: { margin: 0 } }, `管理短網址（${Object.keys(links).length}）`), h('div', { style: { width: 'min(260px, 100%)' } }, search)),
        listBox));
    renderList();
  }

  // 已設定學校帳號登入時，不顯示舊的「管理金鑰」登入方式，避免混淆
  if (SCHOOL_APP_URL) { root.append(publicInfo); store.clear('gh-token'); return; }
  root.append(publicInfo, loginPanel, adminBox);
  if (token) loadLinks().then(showAdmin).catch(e => { token = ''; store.clear('gh-token'); toast(e.message, 'err'); });
}
