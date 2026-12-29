import { act, render, screen } from '@testing-library/react';
import { createApiClient } from 'api-client';
import { ClinicCodeScreen, delayUntil, shortestMs } from './ClinicCodeScreen';
import { qrPath } from '../invite/card';

type Client = ReturnType<typeof createApiClient>;

function fakeClient(codes: { code: string; expires_at: string }[]) {
  let i = 0;
  const GET = vi.fn(async () => ({ data: codes[Math.min(i++, codes.length - 1)] }));
  return { client: { GET } as unknown as Client, GET };
}

const first = { code: 'MFC1.place.1.proofA', expires_at: '2026-12-26T09:00:30Z' };
const second = { code: 'MFC1.place.2.proofB', expires_at: '2026-12-26T09:01:00Z' };
const start = Date.parse('2026-12-26T09:00:00Z');

afterEach(() => vi.useRealTimers());

test('the code is fetched again when it expires and the picture changes', async () => {
  vi.useFakeTimers();
  let clock = start;
  const { client, GET } = fakeClient([first, second]);
  render(<ClinicCodeScreen client={client} hospitalId="h1" now={() => clock} />);
  await act(async () => {});
  expect(screen.getByTestId('qr').getAttribute('d')).toBe(qrPath(first.code).d);
  clock = start + 30000;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(GET).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('qr').getAttribute('d')).toBe(qrPath(second.code).d);
  expect(qrPath(first.code).d).not.toBe(qrPath(second.code).d);
});

test('the wait never drops below one second', () => {
  expect(delayUntil('2026-12-26T09:00:00Z', start + 5000)).toBe(shortestMs);
  expect(delayUntil('2026-12-26T09:00:30Z', start)).toBe(30000);
});

test('the screen shows no patient name and no written code', async () => {
  const { client } = fakeClient([first]);
  const { container } = render(<ClinicCodeScreen client={client} hospitalId="h1" now={() => start} />);
  await screen.findByTestId('qr');
  expect(container.textContent).not.toContain(first.code);
  expect(container.textContent).toMatch(/^Scan to check in/);
  expect(screen.queryByText(/patient/i)).toBeNull();
});

test('a failed request hides the old code and says it is trying again', async () => {
  vi.useFakeTimers();
  const GET = vi.fn().mockResolvedValueOnce({ data: first }).mockResolvedValue({ data: undefined });
  render(<ClinicCodeScreen client={{ GET } as unknown as Client} hospitalId="h1" now={() => start} />);
  await act(async () => {});
  expect(screen.getByTestId('qr')).toBeInTheDocument();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(screen.queryByTestId('qr')).toBeNull();
  expect(screen.getByRole('alert').textContent).toMatch(/Trying again/);
});

test('without a clock the page waits until the code expires before asking again', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  const { client, GET } = fakeClient([first, second]);
  render(<ClinicCodeScreen client={client} hospitalId="h1" />);
  await act(async () => {});
  expect(GET).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(29000);
  });
  expect(GET).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(GET).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('qr').getAttribute('d')).toBe(qrPath(second.code).d);
});
