import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { DashboardScreen } from './DashboardScreen';
import { percent } from './figures';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const base = 'http://fake.test';
const report = { worked_out_at: '2026-12-28T08:00:00Z', total_patients: 1200, admitted_patients: 84, occupancy_rate: 0.825, average_length_of_stay_days: 4.5, readmission_rate: 0.07 };
const trend = { worked_out_at: '2026-12-28T08:00:00Z', points: [{ day: '2026-12-27', occupancy_rate: 0.8, admissions: 12, discharges: 9 }, { day: '2026-12-28', occupancy_rate: 0.9, admissions: 3, discharges: 4 }] };

const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const show = () => render(<DashboardScreen client={createApiClient(base)} hospitalId={null} />);

test('percent keeps the server rate exactly', () => {
  expect(percent(0.825)).toBe('82.5%');
  expect(percent(0.07)).toBe('7%');
});

test('shows the loading state first, then every figure from the server', async () => {
  server.use(http.get(`${base}/reports/dashboard`, () => HttpResponse.json(report)), http.get(`${base}/reports/trends`, () => HttpResponse.json(trend)));
  show();
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('Loading hospital figures');
  const figures = await screen.findByText('Patients registered');
  const list = figures.closest('dl') as HTMLElement;
  expect(within(list).getByText('1200')).toBeInTheDocument();
  expect(within(list).getByText('84')).toBeInTheDocument();
  expect(within(list).getByText('82.5%')).toBeInTheDocument();
  expect(within(list).getByText('4.5 days')).toBeInTheDocument();
  expect(within(list).getByText('7%')).toBeInTheDocument();
});

test('the trend is also a table, so the chart is not the only way to read it', async () => {
  server.use(http.get(`${base}/reports/dashboard`, () => HttpResponse.json(report)), http.get(`${base}/reports/trends`, () => HttpResponse.json(trend)));
  show();
  const table = await screen.findByRole('table', { name: 'Beds in use each day' });
  expect(within(table).getAllByRole('row')).toHaveLength(3);
  expect(within(table).getByText('90')).toBeInTheDocument();
});

test('the waiting list has a place that says it is not built', async () => {
  server.use(http.get(`${base}/reports/dashboard`, () => HttpResponse.json(report)), http.get(`${base}/reports/trends`, () => HttpResponse.json(trend)));
  show();
  expect(await screen.findByRole('heading', { name: /Waiting list/ })).toBeInTheDocument();
  expect(screen.getByText(/waiting list is not built yet/)).toBeInTheDocument();
});

test('an empty hospital says so', async () => {
  server.use(
    http.get(`${base}/reports/dashboard`, () => HttpResponse.json({ ...report, total_patients: 0, admitted_patients: 0 })),
    http.get(`${base}/reports/trends`, () => HttpResponse.json({ ...trend, points: [] })),
  );
  show();
  expect(await screen.findByText('No patients yet')).toBeInTheDocument();
  expect(await screen.findByText('No days to show')).toBeInTheDocument();
});

test('an error is announced and can be retried', async () => {
  let ok = false;
  server.use(
    http.get(`${base}/reports/dashboard`, () => (ok ? HttpResponse.json(report) : HttpResponse.json({ message: 'down' }, { status: 500 }))),
    http.get(`${base}/reports/trends`, () => HttpResponse.json(trend)),
  );
  show();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('hospital figures could not be loaded');
  ok = true;
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Patients registered')).toBeInTheDocument();
});

test('the layout can shrink to phone width', () => {
  const css = readFileSync(resolve(import.meta.dirname, 'figures.css'), 'utf8');
  expect(css).toContain('auto-fit');
  expect(css).toContain('overflow-x: auto');
});
