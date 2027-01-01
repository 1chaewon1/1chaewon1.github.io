// 앱 파일을 한 묶음으로 보관해 두고 거기서 연다. 신호가 약하거나 인터넷이 없어도 바로 열린다.
// 앱 파일을 고치면 아래 번호를 꼭 올린다. 그래야 새 묶음을 받고, 다음에 열 때부터 새 버전이 나온다.
const CACHE = 'stock-note-app-v2';
const FILES = ['./', 'style.css', 'app.js', 'calc.js', 'store.js', 'help.js', 'fonts/regular.woff2', 'fonts/bold.woff2', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE)
  .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('stock-note-app-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const want = e.request.mode === 'navigate' ? self.registration.scope : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(want, { ignoreSearch: true })).then((m) => m || fetch(e.request)));
});
