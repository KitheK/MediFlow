const SHELL = 'shell-v1';
const WARM = ['/', '/manifest.json', '/logo192.png', '/logo512.png', '/favicon.ico'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(WARM))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function keepable(request) {
  if (request.method !== 'GET') return false;
  if (request.headers.get('Authorization')) return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/my/')) return false;
  if (url.pathname.startsWith('/patient/') || url.pathname.startsWith('/staff/')) return request.mode === 'navigate';
  return true;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!keepable(request)) return;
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
  if (event.data && event.data.type === 'forget') {
    event.waitUntil(caches.keys().then((names) => Promise.all(names.map((name) => caches.delete(name)))));
  }
});
