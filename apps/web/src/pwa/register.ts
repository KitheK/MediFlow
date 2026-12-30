import { getAccessToken } from '../app/session';

type Options = { every?: number; register?: boolean };

async function forgetEverything() {
  if (typeof caches !== 'undefined') {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  }
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({ type: 'forget' });
  }
}

export function startInstallSupport({ every = 100, register = true }: Options = {}) {
  if (register && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }
  let had = getAccessToken() !== null;
  const timer = setInterval(() => {
    const has = getAccessToken() !== null;
    if (!has && had) void forgetEverything().catch(() => undefined);
    had = has;
  }, every);
  return () => clearInterval(timer);
}

if (import.meta.env.PROD) startInstallSupport();
