/* 随堂测 Service Worker —— 离线缓存
 * 策略：安装时预缓存全部资源；运行时 stale-while-revalidate（缓存优先，后台更新）。
 * 注意：部署在 GitHub Pages 子路径 /suitangce/ 下，所有路径用相对 './'。
 */
const CACHE = 'suitangce-v1';
const PRECACHE = [
  './', './index.html', './style.css', './app.js', './data.js',
  './manifest.json',
  './assets/idle.png', './assets/proud.png', './assets/laugh.png', './assets/laugh.mp3',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(PRECACHE.map(u => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;

  // 音频 Range 请求：从缓存里切片返回 206，保证 iOS 离线也能播音效
  const range = req.headers.get('range');
  if (range && /\.mp3(\?|$)/.test(u.pathname)) {
    e.respondWith(sliceFromCache(req, u, range));
    return;
  }

  e.respondWith(staleWhileRevalidate(req));
});

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const net = fetch(req).then(res => {
    if (res && res.ok && res.type === 'basic') {
      cache.put(req, res.clone());
    }
    return res;
  }).catch(() => null);
  return hit || (await net) || new Response('离线且无缓存', { status: 503 });
}

async function sliceFromCache(req, u, range) {
  const cache = await caches.open(CACHE);
  let res = await cache.match(req, { ignoreSearch: true });
  if (!res) {
    try { return await fetch(req); } catch (err) { return new Response('', { status: 503 }); }
  }
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : buf.byteLength - 1;
  if (isNaN(start)) start = 0;
  if (end >= buf.byteLength) end = buf.byteLength - 1;
  if (start > end || start >= buf.byteLength) {
    return new Response('', {
      status: 416,
      headers: { 'Content-Range': 'bytes */' + buf.byteLength }
    });
  }
  const part = buf.slice(start, end + 1);
  return new Response(part, {
    status: 206,
    headers: {
      'Content-Type': res.headers.get('content-type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(part.byteLength)
    }
  });
}
