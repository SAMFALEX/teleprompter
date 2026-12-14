// Service worker del Teleprompter: permite abrir la app sin internet.
// Al publicar cambios, sube la versión para que el iPhone descargue lo nuevo.
// IMPORTANTE: todas las herramientas comparten el origen samfalex.github.io,
// así que aquí solo se borran las cachés que empiezan con 'teleprompter-'.
const PREFIX = 'teleprompter-';
const CACHE = PREFIX + 'v0.6.0';
const ASSETS = [
  './',
  './index.html',
  './bookmarklet.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './gm-kit/tokens.css',
  './gm-kit/components.css',
  './gm-kit/icons/ui.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Primero responde desde la caché (rápido y sin conexión) y actualiza en segundo plano.
// Solo atiende pedidos dentro de su propia carpeta.
const SCOPE = new URL('./', self.location).href;
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req)
      .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => cached);
    if (cached) { event.waitUntil(network); return cached; }
    return network;
  })());
});
