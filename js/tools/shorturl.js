// 短網址：不需要伺服器或資料庫。
// 每個短網址是儲存庫裡的一個轉址頁（代碼/index.html），由管理者用自己的 GitHub 權杖建立；
// 權杖只存在管理者自己的瀏覽器，不寫在程式碼裡。訪客只能使用短網址，無法建立。
import { h, toolHeader, field, toast, checkbox, saveAsFile, select } from '../core/ui.js';
import { drawQR, buildSVG } from './qrcode.js';
import { canvasToBlob } from '../core/image.js';
import { readTableFile } from '../core/table-import.js';

const RESERVED = new Set(['css', 'js', 'vendor', 'tests', 'index', 'index.html', 'readme', 'readme.md', '404', '404.html', 'links', 'links.json', 'admin', 'api', 'assets', 'about', 'favicon.ico', 'robots.txt', 'build-version.py', 'license', 't']);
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

  root.append(toolHeader(t, { net: true, badgeText: '需連網・只有管理者可建立', extra: '把長網址變成好記的短網址，例如 hsnuschool.github.io/form。適合表單、活動報名、作品集連結，也能直接產生 QR Code。' }));

  const api = async (path, opts = {}) => {
    const r = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/${path}`, {
      ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    });
    if (r.status === 401) throw new Error('權杖無效或已過期，請重新設定');
    if (r.status === 403) throw new Error('權杖沒有寫入權限，或組織尚未核准此權杖');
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

  // ── 訪客說明 ──
  const publicInfo = h('div', { class: 'panel' },
    h('h3', {}, '如何使用'),
    h('p', { class: 'muted' }, '短網址由網站管理老師建立。需要短網址的師生，請把長網址和想要的代碼交給管理老師。'),
    h('p', { class: 'muted', style: { marginBottom: 0 } }, `短網址格式：${cfg.base.replace(/^https?:\/\//, '')}/代碼，例如 ${cfg.base.replace(/^https?:\/\//, '')}/art2027`));

  // ── 管理者登入 ──
  const tokenIn = h('input', { type: 'password', placeholder: 'github_pat_ 開頭的權杖', autocomplete: 'off' });
  let remember = false;
  const loginPanel = h('div', { class: 'panel' },
    h('h3', {}, '管理者設定'),
    h('p', { class: 'muted' }, `只有擁有「${cfg.owner}/${cfg.repo}」寫入權限的人才能建立短網址。權杖只存在這台裝置的瀏覽器，不會傳到 GitHub 以外的地方。`),
    h('div', { class: 'fields' }, field('GitHub 權杖（Fine-grained token）', tokenIn, { wide: true })),
    checkbox('在這台電腦記住（公用電腦請勿勾選）', false, v => { remember = v; }),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: async () => {
      token = tokenIn.value.trim(); if (!token) return toast('請貼上權杖', 'err');
      try { await loadLinks(); store.set('gh-token', token, remember); tokenIn.value = ''; showAdmin(); toast('已登入管理模式'); }
      catch (e) { token = ''; toast(e.message, 'err'); }
    } }, '進入管理模式')),
    h('details', { style: { marginTop: '12px' } }, h('summary', { style: { cursor: 'pointer', color: 'var(--accent)' } }, '如何取得權杖？（約 3 分鐘，只需做一次）'),
      h('ol', { style: { paddingLeft: '1.3em', fontSize: '.92rem' } },
        h('li', {}, 'GitHub 右上角頭像 → Settings → 最下方 Developer settings → Personal access tokens → Fine-grained tokens → Generate new token'),
        h('li', {}, `Token name 隨意（例如「短網址」）；Expiration 建議 1 年；Resource owner 選「${cfg.owner}」`),
        h('li', {}, `Repository access 選 Only select repositories → ${cfg.repo}`),
        h('li', {}, 'Permissions → Repository permissions → Contents 改成 Read and write'),
        h('li', {}, '按 Generate token，複製 github_pat_ 開頭的文字貼到上面'),
        h('li', {}, `若顯示需要核准：到組織 ${cfg.owner} → Settings → Personal access tokens → Pending requests 按核准`))));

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

  root.append(publicInfo, loginPanel, adminBox);
  if (token) loadLinks().then(showAdmin).catch(e => { token = ''; store.clear('gh-token'); toast(e.message, 'err'); });
}
