// Lưu sẵn các file của app để mở nhanh và dùng được khi không có mạng.
const CACHE = 'kiem-hang-v4';
const FILES = ['./', 'index.html', 'lib.js', 'catalog.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'ocr/tesseract.min.js', 'ocr/worker.min.js', 'ocr/wrap.js',
  'ocr/core/tesseract-core-lstm.wasm.js', 'ocr/core/tesseract-core-simd-lstm.wasm.js',
  'lang/vie.js', 'lang/eng.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin !== location.origin) { e.respondWith(caches.open(CACHE).then(c => fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => c.match(e.request)))); return; }
  // index.html: ưu tiên bản mới nhất khi có mạng; file lớn: lấy từ bộ nhớ đệm
  if (u.pathname.endsWith('/') || u.pathname.endsWith('index.html')) { e.respondWith(fetch(e.request).then(r => { caches.open(CACHE).then(c => c.put(e.request, r.clone())); return r; }).catch(() => caches.match(e.request))); return; }
  e.respondWith(caches.match(e.request).then(m => m || fetch(e.request)));
});
