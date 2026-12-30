import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { MatchesScreen } from './MatchesScreen';
import { compareRecords } from './compare';

const base = 'http://fake.test';
const person = (id: string, over: Record<string, unknown> = {}) => ({
  id, version: 1, first_name: 'Ada', last_name: 'Lovelace', birth_date: '1990-02-03', sex: 'female', phone: '555-0100',
  email: null, address: null, insurance_provider: null, insurance_number: null, medical_record_number: null,
  archived: false, created_at: '2026-01-01T00:00:00Z', changed_at: '2026-01-01T00:00:00Z', ...over,
});
const people: Record<string, unknown> = {
  p1: person('p1'),
  p2: person('p2', { first_name: 'Adah', phone: '555-0199' }),
};
const proposal = (status: string, version = 1) => ({
  id: 'm1', version, status, first_patient_id: 'p1', second_patient_id: 'p2', score: 0.87, decided_by: null, decided_at: null,
});

let sent: unknown[] = [];
let current = proposal('proposed');
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  sent = [];
  current = proposal('proposed');
});
afterAll(() => server.close());

function serve(extra: Parameters<typeof server.use> = [] as never) {
  server.use(
    ...extra,
    http.get(`${base}/matches`, ({ request }) => {
      const status = new URL(request.url).searchParams.get('status');
      return HttpResponse.json({ items: status === current.status ? [current] : [], next: null });
    }),
    http.get(`${base}/patients/:id`, ({ params }) => HttpResponse.json(people[params.id as string] as never)),
    http.post(`${base}/matches/:id/decision`, async ({ request }) => {
      const body = (await request.json()) as { decision: string };
      sent.push(body);
      current = proposal({ join: 'joined', reject: 'rejected', undo: 'undone' }[body.decision] as string, 2);
      return HttpResponse.json(current);
    }),
  );
}

const show = () => render(<MatchesScreen client={createApiClient(base)} />);

test('compareRecords marks only the fields that differ', () => {
  const rows = compareRecords(people.p1 as never, people.p2 as never);
  expect(rows.find((r) => r.label === 'First name')).toMatchObject({ differs: true, first: 'Ada', second: 'Adah' });
  expect(rows.find((r) => r.label === 'Last name')?.differs).toBe(false);
  expect(rows.find((r) => r.label === 'Email')).toMatchObject({ differs: false, first: 'Not recorded' });
});

test('differences are marked in words, not colour alone', async () => {
  serve();
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Compare/ }));
  const table = await screen.findByRole('table', { name: 'The two records side by side' });
  const first = within(table).getByRole('row', { name: /First name/ });
  expect(within(first).getByText('Differs')).toBeInTheDocument();
  const last = within(table).getByRole('row', { name: /Last name/ });
  expect(within(last).getByText('Same')).toBeInTheDocument();
  expect(screen.getByText('2 of 10 fields differ.')).toBeInTheDocument();
});

test('joining asks first and sends the version', async () => {
  serve();
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Compare/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Join records' }));
  expect(sent).toHaveLength(0);
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Join records' }));
  await screen.findByText('Records joined.');
  expect(sent).toEqual([{ decision: 'join', version: 1 }]);
});

test('a join can be undone from the same page', async () => {
  serve();
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Compare/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Join records' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Join records' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Undo join' }));
  await screen.findByText('Join undone.');
  expect(sent).toEqual([{ decision: 'join', version: 1 }, { decision: 'undo', version: 2 }]);
});

test('keeping apart sends reject', async () => {
  serve();
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Compare/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Keep apart' }));
  await screen.findByText('Kept apart.');
  expect(sent).toEqual([{ decision: 'reject', version: 1 }]);
});

test('deciding later sends nothing and closes the comparison', async () => {
  serve();
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Compare/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Decide later' }));
  expect(screen.queryByRole('table', { name: 'The two records side by side' })).toBeNull();
  expect(sent).toHaveLength(0);
});

test('a refused decision shows the server message', async () => {
  serve([http.post(`${base}/matches/:id/decision`, () => HttpResponse.json({ code: 'outdated_version', message: 'The match changed. Open it again.' }, { status: 409 }))]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Compare/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Keep apart' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The match changed. Open it again.');
});

test('a failed load says so', async () => {
  server.use(http.get(`${base}/matches`, () => HttpResponse.error()));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
});

test('no proposals says so', async () => {
  current = proposal('rejected');
  serve();
  show();
  expect(await screen.findByText('No unsure matches are waiting.')).toBeInTheDocument();
});
