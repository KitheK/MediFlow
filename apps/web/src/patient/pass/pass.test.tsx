import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { setAccessToken } from '../../app/session';
import { createApiClient } from 'api-client';
import { qrPath } from '../../staff/invite/card';
import { importSecret, makeCode, fromBase64Url } from './passcode';
import { createClock } from './clock';
import { forgetPass, loadPass, savePass } from './store';
import { PassScreen } from './PassScreen';
import { watchSignOut } from './watch';
import { StrictMode } from 'react';

const vectors = JSON.parse(readFileSync(resolve(process.cwd(), '../../contracts/vectors/pass-code.json'), 'utf8'));
const hex = (text: string) => Uint8Array.from(text.match(/../g)!.map((pair) => parseInt(pair, 16)));
const label = 'AAECAwQFBgcICQoLDA0ODw';
const secretText = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';

const base = 'http://fake.test';
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  vi.useRealTimers();
  globalThis.indexedDB = new IDBFactory();
});
afterAll(() => server.close());

const passItem = { pass_id: 'p1', appointment_id: 'a1', version: 1, status: 'active', opened_at: '2026-12-26T08:00:00Z' };
const receipt = (id: string, extra: object = {}) => ({
  id, appointment_id: 'a1', how: 'scan', display_name: 'Doctor Example', hospital_id: 'h', opened_at: '2026-12-26T10:30:00Z',
  sections: ['allergies', 'medicines'], hidden_count: 3, ...extra,
});

const show = (clock = createClock(), path = '/patient/pass') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <PassScreen client={createApiClient(base)} clock={clock} owner="u1" />
    </MemoryRouter>,
  );

const start = vectors.valid[0].unix_seconds * 1000;
const dateHeader = (ms: number) => new Date(ms).toUTCString();

test('the code matches the shared test values', async () => {
  const key = await importSecret(hex(vectors.secret_hex));
  for (const item of vectors.valid) {
    expect(await makeCode(label, key, item.unix_seconds * 1000)).toBe(item.code);
  }
  expect(fromBase64Url(secretText)).toEqual(hex(vectors.secret_hex));
});

test('the stored key cannot be read back', async () => {
  const key = await importSecret(hex(vectors.secret_hex));
  expect(key.extractable).toBe(false);
  await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key });
  const stored = await loadPass();
  expect(stored?.key.extractable).toBe(false);
  expect(Object.keys(stored!)).not.toContain('secret');
  await forgetPass();
  expect(await loadPass()).toBeNull();
});

test('opening a pass shows a code, keeps the key and changes the code with no connection', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(start);
  let fetches = 0;
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [passItem], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
    http.post(`${base}/my/passes`, () => {
      fetches += 1;
      return HttpResponse.json({ ...passItem, code_label: label, secret: secretText }, { status: 201 });
    }),
  );
  show(createClock(), '/patient/pass?appointment=a1');
  const first = await screen.findByTestId('qr');
  expect(fetches).toBe(1);
  expect(first.getAttribute('d')).toBe(qrPath(vectors.valid[0].code).d);
  server.use(http.all('*', () => HttpResponse.error()));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  await vi.waitFor(() => expect(screen.getByTestId('qr').getAttribute('d')).toBe(qrPath(vectors.valid[1].code).d));
  expect(document.body.textContent).not.toContain(secretText);
});

test('a pass stored on the phone shows without asking to open it again', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(start);
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  let opened = 0;
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.error()),
    http.get(`${base}/my/receipts`, () => HttpResponse.error()),
    http.post(`${base}/my/passes`, () => {
      opened += 1;
      return HttpResponse.json({}, { status: 500 });
    }),
  );
  show();
  expect((await screen.findByTestId('qr')).getAttribute('d')).toBe(qrPath(vectors.valid[0].code).d);
  expect(opened).toBe(0);
});

test('a phone with the wrong time uses the difference learned from the server', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(start - 3600_000);
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [passItem], next: null }, { headers: { Date: dateHeader(start) } })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
  );
  show();
  await vi.waitFor(() => expect(screen.getByTestId('qr').getAttribute('d')).toBe(qrPath(vectors.valid[0].code).d), { timeout: 4000 });
});

test('the learned time difference survives a restart', async () => {
  const clock = createClock();
  await clock.learn(new Date(Date.now() + 5 * 60_000).toUTCString());
  const again = createClock();
  await again.restore();
  expect(Math.abs(again.now() - Date.now() - 5 * 60_000)).toBeLessThan(2000);
});

test('each scan appears as a receipt, and a record opened without the pass says why', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [passItem], next: null })),
    http.get(`${base}/my/receipts`, () =>
      HttpResponse.json({ items: [receipt('r1'), receipt('r2', { how: 'without_scan', reason: 'no_phone' })], next: null }),
    ),
  );
  show();
  const items = await screen.findAllByRole('listitem');
  expect(items).toHaveLength(2);
  expect(items[0].textContent).toMatch(/Doctor Example opened your record/);
  expect(items[0].textContent).toMatch(/allergies, medicines/);
  expect(items[0].textContent).toMatch(/3 sections were left out/);
  expect(items[1].textContent).toMatch(/without your pass/);
  expect(items[1].textContent).toMatch(/no phone/i);
});

test('older receipts load when asked', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [passItem], next: null })),
    http.get(`${base}/my/receipts`, ({ request }) =>
      new URL(request.url).searchParams.get('after')
        ? HttpResponse.json({ items: [receipt('r2', { display_name: 'Nurse Example' })], next: null })
        : HttpResponse.json({ items: [receipt('r1')], next: 'x' }),
    ),
  );
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Show older receipts' }));
  expect(await screen.findByText(/Nurse Example opened your record/)).toBeInTheDocument();
});

test('a pass saved for another person is deleted and not shown', async () => {
  await savePass({ owner: 'someone-else', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
  );
  show();
  await screen.findByText(/no pass/i);
  expect(screen.queryByTestId('qr')).toBeNull();
  expect(await loadPass()).toBeNull();
});

test('a cancelled pass is deleted from the phone', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [{ ...passItem, status: 'cancelled' }], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
  );
  show();
  await screen.findByText(/no pass/i);
  expect(await loadPass()).toBeNull();
});

test('a pass is opened from the list when none is stored', async () => {
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [passItem], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
    http.post(`${base}/my/passes`, () => HttpResponse.json({ ...passItem, code_label: label, secret: secretText }, { status: 201 })),
  );
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Show pass/ }));
  expect(await screen.findByTestId('qr')).toBeInTheDocument();
  expect((await loadPass())?.passId).toBe('p1');
});

test('signing out while the page is open deletes the pass', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [passItem], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
  );
  setAccessToken('token');
  const view = show();
  await screen.findByTestId('qr');
  setAccessToken(null);
  view.unmount();
  await vi.waitFor(async () => expect(await loadPass()).toBeNull());
});

test('a first visit with an appointment and no pass yet creates the pass', async () => {
  let posts = 0;
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
    http.post(`${base}/my/passes`, () => {
      posts += 1;
      return HttpResponse.json({ ...passItem, code_label: label, secret: secretText }, { status: 201 });
    }),
  );
  show(createClock(), '/patient/pass?appointment=a1');
  expect(await screen.findByTestId('qr')).toBeInTheDocument();
  expect(posts).toBe(1);
  expect((await loadPass())?.appointmentId).toBe('a1');
});

test('strict mode opens the pass only once', async () => {
  let posts = 0;
  server.use(
    http.get(`${base}/my/passes`, () => HttpResponse.json({ items: [], next: null })),
    http.get(`${base}/my/receipts`, () => HttpResponse.json({ items: [], next: null })),
    http.post(`${base}/my/passes`, () => {
      posts += 1;
      return HttpResponse.json({ ...passItem, code_label: label, secret: secretText }, { status: 201 });
    }),
  );
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/patient/pass?appointment=a1']}>
        <PassScreen client={createApiClient(base)} clock={createClock()} owner="u1" />
      </MemoryRouter>
    </StrictMode>,
  );
  expect(await screen.findByTestId('qr')).toBeInTheDocument();
  expect(posts).toBe(1);
});

test('signing out from another page deletes the pass key', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  setAccessToken('token');
  watchSignOut(10);
  setAccessToken(null);
  await vi.waitFor(async () => expect(await loadPass()).toBeNull());
});

test('a page load after signing out deletes the pass key before anything else', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  setAccessToken(null);
  vi.resetModules();
  const fresh = await import('./watch');
  fresh.watchSignOut(10);
  await vi.waitFor(async () => expect(await loadPass()).toBeNull());
});

test('leaving the page without a token deletes the pass key', async () => {
  await savePass({ owner: 'u1', passId: 'p1', appointmentId: 'a1', label, key: await importSecret(hex(vectors.secret_hex)) });
  setAccessToken(null);
  window.dispatchEvent(new Event('pagehide'));
  await vi.waitFor(async () => expect(await loadPass()).toBeNull());
});
