const APP_VERSION = '2.23.4';
const CACHE_PREFIX = 'bloom-cache-';
const LEGACY_CACHE_PREFIX = 'brewcraft-cache-';
const CACHE_NAME = `${CACHE_PREFIX}v${APP_VERSION}`;

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './tailwind.css',
  './manifest.json',
  './favicon.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './splash-bean.webp',
  './splash-bean-fill.webp',
  './splash-left.webp',
  './splash-right.webp',
  './splash-smile.webp',
  './splash-logo.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        PRECACHE_ASSETS.map(async (assetUrl) => {
          try {
            const req = new Request(assetUrl, { cache: 'reload' });
            const res = await fetch(req);
            if (res && res.ok) {
              await cache.put(assetUrl, res);
            }
          } catch (err) {
            // 單一資源快取失敗不中斷其餘資源安裝
          }
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => (key.startsWith(CACHE_PREFIX) || key.startsWith(LEGACY_CACHE_PREFIX)) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;
  const isNavigation = request.mode === 'navigate'
    || (isSameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')));

  // HTML 頁面：Network-First 防卡舊版，離線時回退版本化快取
  if (isNavigation) {
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-cache' }))
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('./index.html', clone.clone()).catch(() => {});
              cache.put('./', clone).catch(() => {});
            });
          }
          return networkRes;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match('./index.html'))
            || (await cache.match('./'))
            || (await caches.match(request));
        })
    );
    return;
  }

  // 同源靜態資源：Stale-While-Revalidate，確保離線秒開且線上背景更新
  if (isSameOrigin) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request, { ignoreSearch: false });
        const networkPromise = fetch(request)
          .then((networkRes) => {
            if (networkRes && networkRes.ok) {
              cache.put(request, networkRes.clone()).catch(() => {});
            }
            return networkRes;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const fresh = await networkPromise;
        return fresh || new Response('', { status: 504, statusText: 'Offline' });
      })
    );
    return;
  }

  // Google Fonts：Cache-First，離線時安靜降級系統字體不報錯
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            cache.put(request, networkRes.clone()).catch(() => {});
          }
          return networkRes;
        } catch (err) {
          return new Response(null, { status: 204 });
        }
      })
    );
  }
});
