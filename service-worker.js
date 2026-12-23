// Service Worker básico de Fantasía Impresa
// Permite abrir la app y usarla sin conexión (offline).

const CACHE_NAME = 'fantasia-impresa-v3';

// Archivos propios de la app que se guardan al instalar.
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];

// Recursos externos que la app necesita para verse igual sin conexión
// (Tailwind CSS y Google Fonts). Se guardan al instalarse; si falla
// alguno, la instalación continúa con el resto.
// La librería de Supabase (cdn.jsdelivr.net) NO se cachea aquí: va directo a la red.
const RUNTIME_ASSETS = [
  'https://cdn.tailwindcss.com/',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
  'https://fonts.gstatic.com/'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(
        RUNTIME_ASSETS.map((url) =>
          fetch(url, { mode: 'no-cors' })
            .then((response) => {
              if (response && (response.ok || response.type === 'opaque')) {
                return cache.put(url, response);
              }
            })
            .catch(() => {})
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Supabase (API de datos) y el CDN de su librería siempre van directo a la red:
  // el service worker no intercepta, no bloquea y no guarda en caché estas peticiones.
  if (
    url.hostname === 'supabase.co' ||
    url.hostname.endsWith('.supabase.co') ||
    url.hostname === 'cdn.jsdelivr.net' ||
    url.hostname.endsWith('.cdn.jsdelivr.net')
  ) {
    return;
  }

  // Navegación: red primero, y si no hay conexión se sirve el index en caché.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match(request)) ||
            (await cache.match('./index.html')) ||
            (await cache.match('./')) ||
            new Response('Sin conexión', {
              status: 503,
              statusText: 'Offline',
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            })
          );
        })
    );
    return;
  }

  // Recursos del mismo origen y CDN: caché primero, si no está se busca en red y se guarda.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;

      return fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => {
          // Último recurso para navegaciones directas a index.html
          if (url.origin === self.location.origin && request.destination === 'document') {
            return caches.match('./index.html');
          }
          return new Response('Sin conexión', {
            status: 503,
            statusText: 'Offline',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        });
    })
  );
});
