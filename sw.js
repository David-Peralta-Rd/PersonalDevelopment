/**
 * Service Worker de AXION para modo PWA instalable y uso offline.
 * Estrategia: Network-first con fallback a caché para archivos locales (HTML, CSS, JS, TOML, JSON).
 * Nunca intercepta llamadas externas de autenticación/API (Google OAuth / Drive).
 */

const CACHE_NAME = 'axion-rutina-v7';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/styles/tokens.css',
  './src/styles/math-frames.css',
  './src/styles/layout.css',
  './src/styles/components.css',
  './src/styles/runner.css',
  './src/js/main.js',
  './src/js/toml-parser.js',
  './src/js/state.js',
  './src/js/schedule.js',
  './src/js/audio.js',
  './src/js/math-canvas.js',
  './src/js/tempo-diagram.js',
  './src/js/personal-config.js',
  './src/js/drive-sync.js',
  './src/js/config-modal.js',
  './src/js/help-modal.js',
  './src/js/runner.js',
  './src/js/ui.js',
  './src/config/app.toml',
  './src/data/manifest.json',
  './src/icons/favicon-32.png',
  './src/icons/apple-touch-icon.png',
  './src/icons/icon-192.png',
  './src/icons/icon-512.png',
  './src/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only cache same-origin static assets (never intercept Google OAuth / Drive API calls)
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
