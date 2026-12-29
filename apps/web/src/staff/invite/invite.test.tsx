import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { InviteScreen } from './InviteScreen';
import { joinAddress, qrPath } from './card';

const base = 'http://fake.test';
const code = '7Qx2-Lm9P-4wTb-Zc8R';
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function serve() {
  server.use(
    http.post(`${base}/patients/:p/sign-in-code`, () =>
      HttpResponse.json({ code, expires_at: '2027-01-02T09:30:00Z' }, { status: 201 })),
  );
}

const show = (print = () => {}) =>
  render(<InviteScreen client={createApiClient(base)} patientId="p1" origin="https://clinic.test" print={print} />);

test('the QR code carries the code after the # in the address', async () => {
  serve();
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Make card' }));
  const qr = await screen.findByTestId('qr');
  expect(joinAddress('https://clinic.test', code)).toBe(`https://clinic.test/patient/join#${code}`);
  expect(qr.getAttribute('d')).toBe(qrPath(`https://clinic.test/patient/join#${code}`).d);
  expect(qr.getAttribute('d')).not.toBe(qrPath(`https://clinic.test/patient/join#other`).d);
});

test('staff can print the card', async () => {
  serve();
  const print = vi.fn();
  show(print);
  await userEvent.click(screen.getByRole('button', { name: 'Make card' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Print card' }));
  expect(print).toHaveBeenCalledTimes(1);
  expect(screen.getByText(code)).toBeInTheDocument();
});

test('the code is shown once and cannot be reopened', async () => {
  serve();
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Make card' }));
  await screen.findByText(code);
  await userEvent.click(screen.getByRole('button', { name: 'Close card' }));
  expect(screen.queryByText(code)).toBeNull();
  expect(screen.queryByTestId('qr')).toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/cannot be shown again/);
});

test('a failed request shows an error and no code', async () => {
  server.use(http.post(`${base}/patients/:p/sign-in-code`, () => HttpResponse.json({}, { status: 404 })));
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Make card' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.queryByTestId('qr')).toBeNull();
});

test('a network failure shows an error and frees the button', async () => {
  server.use(http.post(`${base}/patients/:p/sign-in-code`, () => HttpResponse.error()));
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Make card' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Make card' })).toBeEnabled();
});
