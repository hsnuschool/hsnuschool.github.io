// 首頁、路由、收藏、最近使用、深色模式
import { h, toast } from './core/ui.js';
import { CATEGORIES, TOOLS, ICONS } from './registry.js';

const main = document.getElementById('main');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('hsnu-' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('hsnu-' + k, JSON.stringify(v)); } catch { } },
};

document.getElementById('themeBtn').addEventListener('click', () => {
  const root = document.documentElement;
  const cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  try { localStorage.setItem('hsnu-theme', next); } catch { }
});

function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || ICONS.box;
  return s;
}

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" stroke-linejoin="round"/></svg>';

function toolCard(t) {
  const favs = store.get('favs', []);
  const ready = t.status === 'ready';
  const card = h(ready ? 'a' : 'div', { class: 'card' + (ready ? '' : ' disabled'), href: ready ? '#tool-' + t.id : null, 'aria-disabled': ready ? null : 'true' },
    h('span', { class: 'ic' }, icon(t.icon)),
    h('span', {}, h('b', {}, t.title), h('small', {}, t.desc),
      !ready ? h('span', { class: 'tag' }, `第 ${t.phase} 階段`) : t.tag ? h('span', { class: 'tag school' }, t.tag) : t.net ? h('span', { class: 'tag net' }, '首次使用需連網') : null));
  if (ready) {
    const on = favs.includes(t.id);
    card.append(h('button', {
      class: 'fav' + (on ? ' on' : ''), 'aria-label': (on ? '取消收藏 ' : '收藏 ') + t.title, title: on ? '取消收藏' : '加入收藏', html: STAR,
      onclick: e => { e.preventDefault(); e.stopPropagation(); toggleFav(t.id); },
    }));
  }
  return card;
}

function toggleFav(id) {
  const favs = store.get('favs', []);
  const i = favs.indexOf(id);
  if (i >= 0) favs.splice(i, 1); else favs.unshift(id);
  store.set('favs', favs);
  renderResults(document.getElementById('q')?.value || '');
}

let navObserver;
function renderHome(query = '') {
  main.innerHTML = '';
  const input = h('input', { id: 'q', type: 'search', placeholder: '搜尋工具：HEIC、壓縮、PDF、QR Code、字幕…', value: query, 'aria-label': '搜尋工具', autocomplete: 'off', enterkeyhint: 'search' });
  input.addEventListener('input', e => renderResults(e.target.value));
  const ready = TOOLS.filter(t => t.status === 'ready').length;
  main.append(
    h('section', { class: 'hero' },
      h('div', {},
        h('h1', {}, '附中數位百寶箱'),
        h('p', {}, '師生日常需要的圖片、PDF、簡報、QR Code 與字幕工具，集中在同一個網址。不用註冊、沒有廣告，檔案在你的裝置上處理，不會上傳。')),
      h('div', { class: 'facts' },
        h('div', {}, h('b', {}, ready), h('span', {}, '項工具可用')),
        h('div', {}, h('b', {}, '0'), h('span', {}, '個檔案上傳')),
        h('div', {}, h('b', {}, '免費'), h('span', {}, '無廣告、無追蹤'))),
      h('div', { class: 'search' }, h('span', { html: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' }), input, h('kbd', {}, '/'))),
    h('div', { class: 'home' }, h('nav', { class: 'catnav', id: 'catnav', 'aria-label': '工具分類' }), h('div', { id: 'results' })),
  );
  renderResults(query);
}

function renderResults(query) {
  const box = document.getElementById('results');
  const nav = document.getElementById('catnav');
  if (!box) return;
  box.innerHTML = ''; nav.innerHTML = '';
  if (navObserver) navObserver.disconnect();
  const q = query.trim().toLowerCase();
  if (q) {
    nav.classList.add('hidden');
    const hits = TOOLS.filter(t => (t.title + t.desc + (t.keywords || '')).toLowerCase().includes(q))
      .sort((a, b) => (a.status === 'ready' ? 0 : 1) - (b.status === 'ready' ? 0 : 1));
    box.append(h('div', { class: 'section-title' }, h('h2', {}, `「${query.trim()}」的搜尋結果`), h('span', {}, hits.length + ' 項')));
    box.append(hits.length ? h('div', { class: 'grid' }, hits.map(toolCard)) : h('p', { class: 'empty' }, '找不到相符的工具，換個關鍵字試試看。'));
    return;
  }
  nav.classList.remove('hidden');
  nav.append(h('div', { class: 'label' }, '分類'));
  const sections = [];
  const addSection = (id, title, note, ready, planned = []) => {
    const sec = h('section', { class: 'cat-section', id: 'sec-' + id },
      h('div', { class: 'section-title' }, h('h2', {}, title), h('span', {}, note)),
      ready.length ? h('div', { class: 'grid' }, ready.map(toolCard)) : null,
      planned.length ? h('details', { class: 'planned' }, h('summary', {}, `規劃中的工具（${planned.length}）`), h('div', { class: 'grid' }, planned.map(toolCard))) : null);
    box.append(sec);
    const btn = h('button', { type: 'button', 'data-sec': 'sec-' + id, onclick: () => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, title, h('small', {}, ready.length || ''));
    nav.append(btn);
    sections.push(sec);
  };
  const favs = store.get('favs', []).map(id => TOOLS.find(t => t.id === id)).filter(t => t && t.status === 'ready');
  const recent = store.get('recent', []).map(id => TOOLS.find(t => t.id === id)).filter(t => t && t.status === 'ready' && !favs.includes(t)).slice(0, 4);
  if (favs.length) addSection('fav', '我的收藏', '只存在這台裝置', favs);
  if (recent.length) addSection('recent', '最近使用', '只存在這台裝置', recent);
  for (const c of CATEGORIES) {
    const list = TOOLS.filter(t => t.cat === c.id);
    if (!list.length) continue;
    const ready = list.filter(t => t.status === 'ready'), planned = list.filter(t => t.status !== 'ready');
    addSection(c.id, c.title, ready.length ? c.desc : '即將推出', ready, planned);
  }
  navObserver = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.sec === e.target.id));
      const on = nav.querySelector('button.on');
      if (on && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: on.offsetLeft - 20, behavior: 'smooth' });
    }
  }, { rootMargin: '-140px 0px -65% 0px' });
  sections.forEach(s => navObserver.observe(s));
}

document.addEventListener('keydown', e => {
  if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) {
    const q = document.getElementById('q');
    if (q) { e.preventDefault(); q.focus(); }
  }
});

async function renderTool(id) {
  const t = TOOLS.find(x => x.id === id);
  if (!t || t.status !== 'ready') { location.hash = '#home'; return; }
  const recent = store.get('recent', []).filter(x => x !== id);
  recent.unshift(id);
  store.set('recent', recent.slice(0, 12));
  if (navObserver) navObserver.disconnect();
  document.title = t.title + '｜附中數位百寶箱';
  main.innerHTML = '';
  const body = h('div', {}, h('p', { class: 'muted' }, '載入工具中…'));
  main.append(h('a', { class: 'crumb', href: '#home' }, '← 回到全部工具'), body);
  try {
    const mod = await import(`./tools/${t.module}.js`);
    body.innerHTML = '';
    await mod.render(body, t);
  } catch (e) {
    console.error(e);
    body.innerHTML = '';
    body.append(h('div', { class: 'note danger' }, '工具載入失敗：' + e.message + '。請重新整理頁面，或改用較新版本的瀏覽器。'));
  }
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

async function renderAbout() {
  if (navObserver) navObserver.disconnect();
  const mod = await import('./tools/about.js');
  main.innerHTML = '';
  main.append(h('a', { class: 'crumb', href: '#home' }, '← 回到全部工具'));
  const body = h('div');
  main.append(body);
  mod.render(body);
  document.title = '隱私與說明｜附中數位百寶箱';
}

function route() {
  const hash = location.hash || '#home';
  const m = hash.match(/^#(?:\/tool\/|tool-)([\w-]+)/);
  if (m) return renderTool(m[1]);
  if (/^#\/?about/.test(hash)) return renderAbout();
  document.title = '附中數位百寶箱 HSNU Digital Toolbox';
  renderHome();
}
window.addEventListener('hashchange', route);
window.addEventListener('unhandledrejection', e => { console.error(e.reason); });
route();

// ── 可安裝成手機／電腦 App（PWA）──
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !inFrame) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
let deferredInstall = null;
const installBtn = document.getElementById('installBtn');
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; installBtn && installBtn.classList.remove('hidden'); });
installBtn && installBtn.addEventListener('click', async () => {
  if (!deferredInstall) { location.hash = '#about'; return; }
  deferredInstall.prompt();
  const r = await deferredInstall.userChoice.catch(() => null);
  if (r && r.outcome === 'accepted') { toast('已加到桌面'); installBtn.classList.add('hidden'); }
  deferredInstall = null;
});
window.addEventListener('appinstalled', () => installBtn && installBtn.classList.add('hidden'));
export { toast };
