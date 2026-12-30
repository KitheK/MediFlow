import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../app/session';
import { startInstallSupport } from './register';

const root = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

type Handler = (event: Record<string, unknown>) => void;

function loadWorker() {
  const handlers: Record<string, Handler> = {};
  const stores = new Map<string, Map<string, unknown>>();
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (request: Request | string, response: unknown) => {
          store.set(typeof request === 'string' ? request : request.url, response);
        },
        addAll: async (urls: string[]) => urls.forEach((u) => store.set(u, 'shell')),
        match: async (request: Request | string) =>
          store.get(typeof request === 'string' ? request : request.url),
      };
    },
    match: async (request: Request | string) => {
      for (const store of stores.values()) {
        const hit = store.get(typeof request === 'string' ? request : request.url);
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
    location: { origin: 'https://clinic.example' },
  };
  new Function('self', 'caches', 'fetch', read('public/sw.js'))(
    self,
    caches,
    async () => new Response('fresh', { status: 200 }),
  );
  return { handlers, stores, caches };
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

  it('ignores requests that are not plain page and file reads', async () => {
    const { handlers, stores } = loadWorker();
    expect(await fetchThrough(handlers, 'https://clinic.example/assets/a.js', { method: 'POST' })).toBeUndefined();
    expect(await fetchThrough(handlers, 'https://other.example/a.js')).toBeUndefined();
    expect(
      await fetchThrough(handlers, 'https://clinic.example/assets/a.js', {
        headers: { Authorization: 'Bearer x' },
      }),
    ).toBeUndefined();
    expect([...stores.values()].every((s) => s.size === 0)).toBe(true);
  });

  it('deletes everything it kept when told to', async () => {
    const { handlers, stores } = loadWorker();
    await fetchThrough(handlers, 'https://clinic.example/assets/app.js');
    const waits: Promise<unknown>[] = [];
    handlers.message({ data: { type: 'forget' }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(stores.size).toBe(0);
  });
});

describe('sign-out', () => {
  const deleted: string[] = [];
  const post = vi.fn();

  beforeEach(() => {
    deleted.length = 0;
    post.mockClear();
    vi.stubGlobal('caches', {
      keys: async () => ['shell-v1', 'other'],
      delete: async (name: string) => {
        deleted.push(name);
        return true;
      },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn().mockResolvedValue({}),
        ready: Promise.resolve({ active: { postMessage: post } }),
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    vi.unstubAllGlobals();
  });

  it('clears what the phone kept when the token goes away', async () => {
    setAccessToken('token');
    const stop = startInstallSupport({ every: 10, register: false });
    setAccessToken(null);
    await vi.waitFor(() => expect(deleted.sort()).toEqual(['other', 'shell-v1']));
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith({ type: 'forget' }));
    stop();
  });

  it('keeps the app files on a fresh load, which has no token yet', async () => {
    const stop = startInstallSupport({ every: 10, register: false });
    await new Promise((r) => setTimeout(r, 60));
    expect(deleted).toEqual([]);
    stop();
  });

  it('does not clear while signed in', async () => {
    setAccessToken('token');
    const stop = startInstallSupport({ every: 10, register: false });
    await new Promise((r) => setTimeout(r, 60));
    expect(deleted).toEqual([]);
    stop();
  });
});
