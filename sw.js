// 附中數位百寶箱：離線快取（只快取本站檔案；使用者的檔案從不經過這裡）
const CACHE = 'hsnu-toolbox-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

async function putVersioned(req, res) {
  const cache = await caches.open(CACHE);
  const url = new URL(req.url);
  // 同一個檔案只保留最新版本，避免快取越積越多
  for (const k of await cache.keys()) { const u = new URL(k.url); if (u.pathname === url.pathname && u.search !== url.search) cache.delete(k); }
  await cache.put(req, res);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;               // CDN、Google 等外部請求不處理
  if (url.pathname.startsWith('/apps-script/')) return;     // 短網址後台介面每次都取最新
  if (url.pathname === '/sw.js') return;

  // 頁面：先連網，失敗時用快取的首頁（離線也能開啟工具）
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && (url.pathname === '/' || url.pathname === '/index.html')) (await caches.open(CACHE)).put('/index.html', res.clone());
        return res;
      } catch { return (await caches.match('/index.html')) || Response.error(); }
    })());
    return;
  }
  // 有版本號的檔案（?v=）內容不會變：先用快取
  if (url.searchParams.has('v')) {
    e.respondWith((async () => {
      const hit = await caches.match(req); if (hit) return hit;
      const res = await fetch(req); if (res.ok) putVersioned(req, res.clone()); return res;
    })());
    return;
  }
  // 其他（套件、圖示、資料）：先用快取、背景更新
  e.respondWith((async () => {
    const hit = await caches.match(req);
    const net = fetch(req).then(async res => { if (res.ok) (await caches.open(CACHE)).put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  })());
});
