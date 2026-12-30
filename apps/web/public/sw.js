const SHELL = 'shell-v1';
const WARM = ['/', '/manifest.json', '/logo192.png', '/logo512.png', '/favicon.ico'];

const appFile = (address) => {
  const url = new URL(address);
  return url.origin === self.location.origin && !url.search && (WARM.includes(url.pathname) || url.pathname.startsWith('/assets/'));
};

async function warm() {
  const cache = await caches.open(SHELL);
  await cache.addAll(WARM);
  const start = await (await cache.match('/')).text();
  await cache.addAll([...start.matchAll(/"(\/assets\/[^"]+)"/g)].map((found) => found[1]));
}

async function forget() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name !== SHELL).map((name) => caches.delete(name)));
  const cache = await caches.open(SHELL);
  const kept = await cache.keys();
  await Promise.all(kept.filter((request) => !appFile(request.url)).map((request) => cache.delete(request)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(warm().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function keepable(request) {
  if (request.headers.get('Authorization')) return false;
  return request.mode === 'navigate' || appFile(request.url);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (!keepable(request)) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/')));
    return;
  }
  event.respondWith(
    fetch(request).then((response) => {
      if (response && response.ok && response.type !== 'opaque') {
        const copy = response.clone();
        event.waitUntil(caches.open(SHELL).then((cache) => cache.put(request, copy)));
      }
      return response;
    }).catch(() => caches.match(request)),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'forget') event.waitUntil(forget());
});
