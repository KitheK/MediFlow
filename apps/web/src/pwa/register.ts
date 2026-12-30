import { getAccessToken } from '../app/session';

type Options = { every?: number; register?: boolean };

export function startInstallSupport({ every = 100, register = true }: Options = {}) {
  if (register && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }
  let had = getAccessToken() !== null;
  const check = () => {
    const has = getAccessToken() !== null;
    if (had && !has) navigator.serviceWorker?.controller?.postMessage({ type: 'forget' });
    had = has;
  };
  const timer = setInterval(check, every);
  window.addEventListener('pagehide', check);
  return () => {
    clearInterval(timer);
    window.removeEventListener('pagehide', check);
  };
}

if (import.meta.env.PROD) startInstallSupport();
