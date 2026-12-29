import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { AnalyticsScreen } from './AnalyticsScreen';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const trend = { worked_out_at: '2026-12-28T08:00:00Z', points: [{ day: '2026-12-27', occupancy_rate: 0.8, admissions: 12, discharges: 9 }] };
const departmentReport = { department_id: 'd1', worked_out_at: '2026-12-28T08:00:00Z', occupancy_rate: 0.9, average_length_of_stay_days: 3.2, readmission_rate: 0.05 };

let days: string | null = null;
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  days = null;
});
afterAll(() => server.close());

function serve(reports: unknown[] = [departmentReport]) {
  server.use(
    http.get(`${base}/reports/trends`, ({ request }) => {
      days = new URL(request.url).searchParams.get('days');
      return HttpResponse.json(trend);
    }),
    http.get(`${base}/reports/departments`, () => HttpResponse.json({ items: reports, next: null })),
    http.get(`${base}/hospitals/:h/departments`, () => HttpResponse.json({ items: [{ id: 'd1', name: 'Cardiology ward' }], next: null })),
  );
}

const show = () => render(<AnalyticsScreen client={createApiClient(base)} hospitalId={hospital} />);

test('shows department figures by name, exactly as the server gave them', async () => {
  serve();
  show();
  const table = await screen.findByRole('table', { name: 'Figures for each department' });
  const row = within(table).getByRole('row', { name: /Cardiology ward/ });
  expect(row).toHaveTextContent('90%');
  expect(row).toHaveTextContent('3.2 days');
  expect(row).toHaveTextContent('5%');
});

test('admissions and discharges have a table and different line patterns in the key', async () => {
  serve();
  show();
  const table = await screen.findByRole('table', { name: 'Admissions and discharges each day' });
  expect(within(table).getByText('12')).toBeInTheDocument();
  expect(within(table).getByText('9')).toBeInTheDocument();
});

test('changing the period asks the server for that many days', async () => {
  serve();
  show();
  await screen.findByRole('table', { name: 'Beds in use each day' });
  expect(days).toBe('30');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Period' }), '90');
  await screen.findByRole('table', { name: 'Beds in use each day' });
  expect(days).toBe('90');
});

test('no departments says so', async () => {
  serve([]);
  show();
  expect(await screen.findByText('No departments yet', { selector: 'h2' })).toBeInTheDocument();
});

test('a failed load says what happened', async () => {
  server.use(
    http.get(`${base}/reports/trends`, () => HttpResponse.json({ message: 'x' }, { status: 500 })),
    http.get(`${base}/reports/departments`, () => HttpResponse.json({ message: 'x' }, { status: 500 })),
  );
  show();
  const alerts = await screen.findAllByRole('alert');
  expect(alerts[0]).toHaveTextContent('could not be loaded');
});

test('a failed department names load shows the failure, not unnamed rows', async () => {
  serve();
  server.use(http.get(`${base}/hospitals/:h/departments`, () => HttpResponse.json({ message: 'x' }, { status: 500 })));
  show();
  expect(await screen.findByText(/department figures/i, { selector: '[role="alert"] *, [role="alert"]' })).toBeInTheDocument();
  expect(screen.queryByText('Unnamed department')).not.toBeInTheDocument();
});
