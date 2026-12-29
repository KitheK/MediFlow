import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { AppointmentsScreen } from './AppointmentsScreen';
import { nextStep } from './steps';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const appointment = (id: string, status: string, extra = {}) => ({
  id, version: 2, patient_id: 'p1', hospital_id: hospital, procedure_type: 'blood_test', status,
  starts_at: '2026-12-30T09:00:00Z', proposed_starts_at: null, how_to_prepare: null, decline_reason: null,
  created_at: '2026-12-26T10:00:00Z', changed_at: '2026-12-26T10:00:00Z', ...extra,
});

let sent: { url: string; body: unknown }[] = [];
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  sent = [];
});
afterAll(() => server.close());

const record = (name: string, answer: unknown, status = 200) =>
  http.post(`${base}/appointments/:id/${name}`, async ({ request }) => {
    sent.push({ url: new URL(request.url).pathname, body: await request.json() });
    return HttpResponse.json(answer as never, { status });
  });

function serve(extra: Parameters<typeof server.use> = [] as never) {
  server.use(
    ...extra,
    http.get(`${base}/hospitals/:h/waiting-list`, () => HttpResponse.json({ items: [appointment('a1', 'requested', { version: 1 })], next: null })),
    http.get(`${base}/appointments`, () =>
      HttpResponse.json({
        items: [
          appointment('a1', 'requested', { version: 1 }),
          appointment('a2', 'confirmed'),
          appointment('a3', 'moved', { proposed_starts_at: '2026-12-31T10:00:00Z' }),
          appointment('a4', 'arrived'),
          appointment('a5', 'completed'),
        ],
        next: null,
      })),
    http.get(`${base}/patients/:id`, () => HttpResponse.json({ id: 'p1', first_name: 'Ada', last_name: 'Example' })),
  );
}

const show = () => render(<AppointmentsScreen client={createApiClient(base)} hospitalId={hospital} />);

test('nextStep follows the contract', () => {
  expect([nextStep('confirmed'), nextStep('moved'), nextStep('arrived'), nextStep('requested'), nextStep('completed'), nextStep('cancelled')]).toEqual(['arrived', 'confirm-move', 'complete', null, null, null]);
});

test('the waiting list names the patient and the request', async () => {
  serve();
  show();
  const table = await screen.findByRole('table', { name: 'Waiting list' });
  expect(await within(table).findByText('Ada Example')).toBeInTheDocument();
  expect(within(table).getByText('Blood test')).toBeInTheDocument();
  expect(screen.getByText('1 request is waiting, the longest wait first.')).toBeInTheDocument();
});

test('a request is answered straight from the waiting list', async () => {
  serve([record('confirm', appointment('a1', 'confirmed'))]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm Ada Example' }));
  await userEvent.type(screen.getByLabelText('How to prepare'), 'Do not eat first.');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
  await screen.findByText('Appointment confirmed.');
  expect(sent).toEqual([{ url: '/appointments/a1/confirm', body: { version: 1, how_to_prepare: 'Do not eat first.' } }]);
});

test('confirming needs a way to prepare', async () => {
  serve();
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm Ada Example' }));
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
  expect(await screen.findByText('Say how the patient should prepare.')).toBeInTheDocument();
  expect(sent).toEqual([]);
});

test('turning a request down asks first and sends nothing until confirmed', async () => {
  serve([record('decline', appointment('a1', 'cancelled'))]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Turn down Ada Example' }));
  await userEvent.type(screen.getByLabelText('Reason'), 'No free slot.');
  await userEvent.click(screen.getByRole('button', { name: 'Turn down request' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveTextContent('No free slot.');
  expect(sent).toEqual([]);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep request' }));
  expect(sent).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Turn down request' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Turn down' }));
  await screen.findByText('Request turned down.');
  expect(sent).toEqual([{ url: '/appointments/a1/decline', body: { version: 1, reason: 'No free slot.' } }]);
});

test('a refusal is shown on the form', async () => {
  serve([record('confirm', { code: 'outdated_version', message: 'Somebody else changed this.' }, 409)]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm Ada Example' }));
  await userEvent.type(screen.getByLabelText('How to prepare'), 'Water only.');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
  expect(await screen.findByText('Somebody else changed this.')).toBeInTheDocument();
});

test('after a refusal the next send uses the newest version', async () => {
  let version = 1;
  serve([
    record('confirm', { code: 'outdated_version', message: 'Somebody else changed this.' }, 409),
    http.get(`${base}/hospitals/:h/waiting-list`, () => HttpResponse.json({ items: [appointment('a1', 'requested', { version: version++ })], next: null })),
  ]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm Ada Example' }));
  await userEvent.type(screen.getByLabelText('How to prepare'), 'Water only.');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
  await screen.findByText('Somebody else changed this.');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
  await screen.findByText('Somebody else changed this.');
  expect(sent.map((s) => (s.body as { version: number }).version)).toEqual([1, 2]);
});

test('later steps send the version', async () => {
  serve([record('arrived', appointment('a2', 'arrived')), record('confirm-move', appointment('a3', 'confirmed')), record('complete', appointment('a4', 'completed'))]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Mark arrived: Ada Example' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm move: Ada Example' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Mark completed: Ada Example' }));
  expect(screen.getByText(/move to/)).toBeInTheDocument();
  expect(sent.map((s) => s.url)).toEqual(['/appointments/a2/arrived', '/appointments/a3/confirm-move', '/appointments/a4/complete']);
  expect(sent.every((s) => (s.body as { version: number }).version === 2)).toBe(true);
});

test('a failed load says so', async () => {
  server.use(
    http.get(`${base}/hospitals/:h/waiting-list`, () => HttpResponse.error()),
    http.get(`${base}/appointments`, () => HttpResponse.error()),
  );
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
});

test('while an answer is being sent, no other request can be opened', async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  serve([http.post(`${base}/appointments/:id/confirm`, async () => {
    await held;
    return HttpResponse.json(appointment('a1', 'confirmed') as never);
  })]);
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm Ada Example' }));
  await userEvent.type(screen.getByLabelText('How to prepare'), 'Water only.');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
  expect(screen.getByRole('button', { name: 'Confirm Ada Example' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Turn down Ada Example' })).toBeDisabled();
  release();
  await screen.findByText('Appointment confirmed.');
});
