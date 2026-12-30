import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { CheckInScreen } from './CheckInScreen';
import { decodeQR } from 'qr/decode.js';
import { cleanCode, NOT_ACCEPTED, SERVER_TROUBLE } from './checkin';

vi.mock('qr/decode.js', () => ({ decodeQR: vi.fn() }));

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

test('every refusal shows the same message and keeps the page usable', async () => {
  serve(() => HttpResponse.json({ code: 'not_found', message: 'x' }, { status: 404 }));
  show();
  typeAndSend('MFC1.old');
  expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work");
  expect(screen.getByRole('alert').textContent).toBe(NOT_ACCEPTED);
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

test('the scan button is only offered when the phone has a camera', () => {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  show();
  expect(screen.queryByRole('button', { name: 'Scan the code' })).toBeNull();
});

test('without BarcodeDetector the camera picture is still read', async () => {
  const stop = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop }] }) } });
  delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(2);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(2);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => undefined,
    getImageData: () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }),
  } as unknown as CanvasRenderingContext2D);
  vi.mocked(decodeQR).mockReturnValue('MFC1.picture');
  const bodies: unknown[] = [];
  serve(() => HttpResponse.json(visit), bodies);
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Scan the code' }));
  expect(await screen.findByText('You are checked in')).toBeInTheDocument();
  expect(bodies).toEqual([{ code: 'MFC1.picture' }]);
  await waitFor(() => expect(stop).toHaveBeenCalled());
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

test('a code is only trimmed, so a percent sign is kept', () => {
  expect(cleanCode('  50% off ')).toBe('50% off');
});

test('typing a percent sign sends it as it is', async () => {
  const bodies: unknown[] = [];
  serve(() => HttpResponse.json({}, { status: 404 }), bodies);
  show();
  typeAndSend('50%');
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(bodies).toEqual([{ code: '50%' }]);
});

test('an expired sign-in tells the patient to sign in again', async () => {
  serve(() => HttpResponse.json({}, { status: 401 }));
  show();
  typeAndSend('MFC1.abc');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(SERVER_TROUBLE));
});

test('a server failure has its own message', async () => {
  serve(() => HttpResponse.json({}, { status: 500 }));
  show();
  typeAndSend('MFC1.abc');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(SERVER_TROUBLE));
});

function cameraWith(getUserMedia: () => Promise<unknown>) {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class {
    detect = async () => [];
  };
}

test('a refused camera shows its message', async () => {
  cameraWith(() => Promise.reject(new Error('denied')));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Scan the code' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("The camera couldn't be used");
});

test('a scanned percent sign still stops the camera and checks in', async () => {
  const stop = vi.fn();
  cameraWith(() => Promise.resolve({ getTracks: () => [{ stop }] }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class {
    detect = async () => [{ rawValue: '50% off' }];
  };
  const bodies: unknown[] = [];
  serve(() => HttpResponse.json({}, { status: 404 }), bodies);
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Scan the code' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(bodies).toEqual([{ code: '50% off' }]);
  await waitFor(() => expect(stop).toHaveBeenCalled());
});

test('closing the scanner before the camera answers still stops the camera', async () => {
  const stop = vi.fn();
  let allow: (stream: unknown) => void = () => undefined;
  cameraWith(() => new Promise((resolve) => (allow = resolve)));
  serve(() => HttpResponse.json(visit));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Scan the code' }));
  typeAndSend('MFC1.abc');
  expect(await screen.findByText('You are checked in')).toBeInTheDocument();
  allow({ getTracks: () => [{ stop }] });
  await waitFor(() => expect(stop).toHaveBeenCalled());
});
