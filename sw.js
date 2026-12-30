// 앱 파일을 모두 크롬북에 저장해 인터넷 없이도 열리게 한다.
// 파일을 하나라도 고치면 VERSION을 바꿔야 새 내용이 내려간다.
const VERSION = 'v1';
const CACHE = `opo-kiosk-${VERSION}`;
const FILES = [
  './', 'index.html', 'test.html', 'style.css', 'app.js', 'ui.js', 'admin.js', 'checkout.js', 'logic.js', 'db.js', 'photo.js', 'cutout-worker.js', 'test.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/GothicA1-Medium.woff2', 'fonts/GothicA1-Bold.woff2', 'fonts/GothicA1-ExtraBold.woff2',
  'vendor/ort.wasm.min.js', 'vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-wasm-simd-threaded.wasm', 'models/u2netp.onnx',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('opo-kiosk-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(e.request, { ignoreSearch: true })) ?? fetch(e.request);
  })());
});
