import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { CheckInScreen } from './CheckInScreen';
import { cleanCode } from './checkin';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const visit = {
  appointment_id: '019b5a00-0000-7000-8000-000000000501',
  hospital_id: hospital,
  starts_at: '2026-12-26T09:30:00Z',
  preparation: ['Bring your medicine list.', 'Do not eat for two hours before blood tests.'],
};

const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  window.history.replaceState(null, '', '/');
  delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
});
afterAll(() => server.close());

const serve = (reply: () => Response, bodies: unknown[] = []) =>
  server.use(
    http.post(`${base}/my/check-ins`, async ({ request }) => {
      bodies.push(await request.json());
      return reply();
    }),
    http.get(`${base}/my/hospitals`, () => HttpResponse.json({ items: [{ id: hospital, title: 'Northside Clinic' }], next: null })),
  );
const show = () => render(<CheckInScreen client={createApiClient(base)} />);
const typeAndSend = (code: string) => {
  fireEvent.change(screen.getByLabelText('Clinic code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
};

test('checking in shows the appointment, the place and how to prepare', async () => {
  const bodies: unknown[] = [];
  serve(() => HttpResponse.json(visit), bodies);
  show();
  typeAndSend('  MFC1.abc  ');
  expect(await screen.findByText('You are checked in')).toBeInTheDocument();
  expect(await screen.findByText('Northside Clinic')).toBeInTheDocument();
  expect(screen.getByText(/26 December/)).toBeInTheDocument();
  expect(screen.getByText('Bring your medicine list.')).toBeInTheDocument();
  expect(screen.getByText('Do not eat for two hours before blood tests.')).toBeInTheDocument();
  expect(bodies).toEqual([{ code: 'MFC1.abc' }]);
});

test('with nothing to prepare the page says so', async () => {
  serve(() => HttpResponse.json({ ...visit, preparation: [] }));
  show();
  typeAndSend('MFC1.abc');
  expect(await screen.findByText('Nothing needs to be prepared.')).toBeInTheDocument();
});

test('the place is a plain line when the hospital list cannot load', async () => {
  serve(() => HttpResponse.json(visit));
  server.use(http.get(`${base}/my/hospitals`, () => HttpResponse.json({}, { status: 500 })));
  show();
  typeAndSend('MFC1.abc');
  expect(await screen.findByText('This clinic')).toBeInTheDocument();
  expect(screen.getByText('Bring your medicine list.')).toBeInTheDocument();
});

test('a code in the address is sent once, then taken out of the address', async () => {
  const bodies: unknown[] = [];
  serve(() => HttpResponse.json(visit), bodies);
  window.history.replaceState(null, '', '/patient/checkin#MFC1.fromscan');
  show();
  expect(await screen.findByText('You are checked in')).toBeInTheDocument();
  expect(bodies).toEqual([{ code: 'MFC1.fromscan' }]);
  expect(window.location.hash).toBe('');
});

test('every refusal shows the same message and keeps the page usable', async () => {
  serve(() => HttpResponse.json({ code: 'not_found', message: 'x' }, { status: 404 }));
  show();
  typeAndSend('MFC1.old');
  expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work");
  expect(screen.getByRole('alert')).not.toHaveTextContent('appointment today at');
  expect(screen.getByRole('button', { name: 'Check in' })).toBeEnabled();
});

test('too many tries and a lost connection are told apart', async () => {
  serve(() => HttpResponse.json({}, { status: 429 }));
  show();
  typeAndSend('MFC1.abc');
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries');
  server.use(http.post(`${base}/my/check-ins`, () => HttpResponse.error()));
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("couldn't reach MediFlow"));
});

test('Check in waits for a code', () => {
  show();
  expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled();
});

test('the scan button is only offered when the phone can read codes', () => {
  show();
  expect(screen.queryByRole('button', { name: 'Scan the code' })).toBeNull();
});

test('a scanned code checks in and the camera stops', async () => {
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class {
    detect = async () => [{ rawValue: 'MFC1.scanned' }];
  };
  const bodies: unknown[] = [];
  serve(() => HttpResponse.json(visit), bodies);
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Scan the code' }));
  expect(await screen.findByText('You are checked in')).toBeInTheDocument();
  expect(bodies).toEqual([{ code: 'MFC1.scanned' }]);
  await waitFor(() => expect(stop).toHaveBeenCalled());
});

test('a code is cleaned of the address wrapping', () => {
  expect(cleanCode('code=MFC1.a%20b')).toBe('MFC1.a b');
  expect(cleanCode('#MFC1.x')).toBe('MFC1.x');
});
