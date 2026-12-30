import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../app/session';
import { startInstallSupport } from './register';

const root = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

type Handler = (event: Record<string, unknown>) => void;

const site = 'https://clinic.example';
const START = '<script type="module" src="/assets/index-1.js"></script><link rel="stylesheet" href="/assets/index-1.css">';
const full = (request: Request | string) => (typeof request === 'string' ? new URL(request, site).href : request.url);

async function tell(handler: Handler, event: Record<string, unknown> = {}) {
  const waits: Promise<unknown>[] = [];
  handler({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
  await Promise.all(waits);
}

function loadWorker() {
  const handlers: Record<string, Handler> = {};
  const sent: [string, string | undefined][] = [];
  const stores = new Map<string, Map<string, unknown>>();
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (request: Request | string, response: unknown) => {
          store.set(full(request), response);
        },
        addAll: async (urls: string[]) => urls.forEach((u) => store.set(full(u), new Response(u === '/' ? START : 'file'))),
        match: async (request: Request | string) => store.get(full(request)),
        keys: async () => [...store.keys()].map((url) => new Request(url)),
        delete: async (request: Request) => store.delete(request.url),
      };
    },
    match: async (request: Request | string) => {
      for (const store of stores.values()) {
        const hit = store.get(full(request));
        if (hit) return hit;
      }
      return undefined;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn;
    },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
    location: { origin: site },
  };
  new Function('self', 'caches', 'fetch', read('public/sw.js'))(
    self,
    caches,
    async (request: Request, options?: RequestInit) => {
      sent.push([request.url, options?.cache]);
      return new Response('fresh', { status: 200 });
    },
  );
  return { handlers, stores, caches, sent };
}

async function fetchThrough(handlers: Record<string, Handler>, url: string, init?: RequestInit) {
  const request = new Request(url, init);
  let answer: Promise<Response> | undefined;
  const waits: Promise<unknown>[] = [];
  handlers.fetch({
    request,
    respondWith: (p: Promise<Response>) => {
      answer = p;
    },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  });
  await Promise.all(waits);
  return answer;
}

describe('install files', () => {
  it('has a manifest that Android and iPhone can install', () => {
    const manifest = JSON.parse(read('public/manifest.json'));
    expect(manifest.name).toBe('MediFlow');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  });

  it('points the page at the manifest and the iPhone settings', () => {
    const html = read('index.html');
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('apple-mobile-web-app-capable');
    expect(html).toContain('apple-mobile-web-app-title');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('/src/pwa/register.ts');
    expect(html).toContain('#0B5F5C');
  });
});

describe('service worker', () => {
  it('keeps the app files and never an answer from the server', async () => {
    const { handlers, stores } = loadWorker();
    await fetchThrough(handlers, 'https://clinic.example/assets/app.js');
    await fetchThrough(handlers, 'https://clinic.example/api/my/history');
    await fetchThrough(handlers, 'https://clinic.example/my/treatments');
    const kept = [...stores.values()].flatMap((s) => [...s.keys()]);
    expect(kept).toContain('https://clinic.example/assets/app.js');
    expect(kept.some((k) => k.includes('/api') || k.includes('/my/'))).toBe(false);
  });

  it('leaves anything that is not a read alone', async () => {
    const { handlers, sent } = loadWorker();
    expect(await fetchThrough(handlers, 'https://clinic.example/assets/a.js', { method: 'POST' })).toBeUndefined();
    expect(sent).toEqual([]);
  });

  it.each([
    ['https://clinic.example/my/patient', { headers: { Authorization: 'Bearer x' } }],
    ['https://clinic.example/assets/a.js', { headers: { Authorization: 'Bearer x' } }],
    ['https://other.example/patients/1', undefined],
  ])('tells the browser not to keep the answer from %s either', async (url, init) => {
    const { handlers, stores, sent } = loadWorker();
    await fetchThrough(handlers, url, init);
    expect(sent).toEqual([[url, 'no-store']]);
    expect([...stores.values()].every((s) => s.size === 0)).toBe(true);
  });

  it.each(['/patients/019b5a00-0000-7000-8000-000000000201', '/hospitals/h/beds', '/session', '/patient/record', '/anything-new'])(
    'never keeps %s, even without a sign-in header', async (path) => {
      const { handlers, stores } = loadWorker();
      await fetchThrough(handlers, site + path);
      expect([...stores.values()].every((s) => s.size === 0)).toBe(true);
    });

  it('has the start page and the files it needs from the first visit', async () => {
    const { handlers, caches } = loadWorker();
    await tell(handlers.install);
    for (const file of ['/', '/assets/index-1.js', '/assets/index-1.css']) expect(await caches.match(file)).toBeDefined();
  });

  it('keeps only the app files after sign-out, so the start page still opens offline', async () => {
    const { handlers, stores, caches } = loadWorker();
    await tell(handlers.install);
    await (await caches.open('shell-v1')).put(`${site}/patients/1`, 'a record');
    await (await caches.open('something-else')).put(`${site}/assets/a.js`, 'old');
    await tell(handlers.message, { data: { type: 'forget' } });
    expect([...stores.keys()]).toEqual(['shell-v1']);
    expect(await caches.match(`${site}/patients/1`)).toBeUndefined();
    expect(await caches.match('/')).toBeDefined();
    expect(await caches.match('/assets/index-1.js')).toBeDefined();
  });
});

describe('sign-out', () => {
  const post = vi.fn();
  let stop = () => {};

  beforeEach(() => {
    post.mockClear();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: { postMessage: post } } });
  });

  afterEach(() => {
    stop();
    setAccessToken(null);
  });

  it('tells the worker when the token goes away', async () => {
    setAccessToken('token');
    stop = startInstallSupport({ every: 10, register: false });
    setAccessToken(null);
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith({ type: 'forget' }));
  });

  it('tells the worker even when signing out leaves the page at once', () => {
    setAccessToken('token');
    stop = startInstallSupport({ every: 60_000, register: false });
    setAccessToken(null);
    window.dispatchEvent(new Event('pagehide'));
    expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'forget' });
  });

  it('says nothing on a fresh load or while signed in', async () => {
    stop = startInstallSupport({ every: 10, register: false });
    await new Promise((r) => setTimeout(r, 40));
    setAccessToken('token');
    await new Promise((r) => setTimeout(r, 40));
    window.dispatchEvent(new Event('pagehide'));
    expect(post).not.toHaveBeenCalled();
  });
});
