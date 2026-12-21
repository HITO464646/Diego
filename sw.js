// Service worker: cachea el juego para jugar sin conexión.
const CACHE = 'gt3career-v7';
const FILES = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/main.js', 'js/util.js', 'js/career.js', 'js/audio.js', 'js/input.js', 'js/ui.js', 'js/track.js', 'js/trackview.js', 'js/carphys.js', 'js/carmodel.js', 'js/ai.js', 'js/race.js', 'js/world.js', 'js/jobs.js',
  'js/vendor/three.module.js', 'js/vendor/three.core.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
