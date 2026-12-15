// Bộ nhớ đệm của app: dùng được khi không có mạng, và tự lấy bản mới khi có mạng.
// - File app (giao diện, xử lý ảnh, danh mục): lấy bản mới từ mạng trước; mạng chậm quá 3 giây hoặc mất mạng thì dùng bản đã lưu.
// - File bộ đọc chữ (nặng, gần như không đổi): dùng bản đã lưu ngay, nếu chưa có thì tải về.
const CACHE = 'kiem-hang-v16';
const APP = ['./', 'index.html', 'lib.js', 'catalog.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const OCR = ['ocr/tesseract.min.js', 'ocr/worker.min.js', 'ocr/wrap.js',
  'ocr/core/tesseract-core-lstm.wasm.js', 'ocr/core/tesseract-core-simd-lstm.wasm.js', 'lang/vie.js', 'lang/eng.js'];
const FRESH = /\/(index\.html|lib\.js|catalog\.js|manifest\.webmanifest)?$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([...APP, ...OCR].map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function fromNetwork(req, cache) {
  return fetch(req, { cache: 'no-cache' }).then(r => { if (r && r.ok) cache.put(req, r.clone()); return r; });
}

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) {
    // phông chữ Google: dùng bản đã lưu nếu có
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(m => m || fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }))));
    return;
  }
  if (FRESH.test(u.pathname)) {
    e.respondWith(caches.open(CACHE).then(c => {
      const net = fromNetwork(req, c);
      const timeout = new Promise(res => setTimeout(() => res(null), 3000));
      return Promise.race([net.catch(() => null), timeout]).then(r => r || c.match(req, { ignoreSearch: true }).then(m => m || net));
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }).then(m => m || fromNetwork(req, c))));
});
