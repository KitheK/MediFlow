import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { BedsScreen } from './BedsScreen';
import { bedCounts } from './roles';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const department = { id: 'd1', name: 'Cardiology ward' };
const bed = (id: string, status: string) => ({ id, version: 3, hospital_id: hospital, department_id: 'd1', bed_number: `B-${id}`, status });
const gear = { id: 'q1', version: 4, hospital_id: hospital, department_id: 'd1', name: 'Ventilator', equipment_type: 'respiratory', status: 'available' };

let sent: { method: string; body: unknown }[] = [];
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  sent = [];
});
afterAll(() => server.close());

function serve(extra: Parameters<typeof server.use> = [] as never) {
  server.use(
    ...extra,
    http.get(`${base}/hospitals/:h/departments`, () => HttpResponse.json({ items: [department], next: null })),
    http.get(`${base}/hospitals/:h/beds`, () =>
      HttpResponse.json({ items: [bed('1', 'available'), bed('2', 'occupied'), bed('3', 'maintenance'), bed('4', 'available')], next: null })),
    http.get(`${base}/hospitals/:h/equipment`, () => HttpResponse.json({ items: [gear], next: null })),
  );
}

const show = (role: string) => render(<BedsScreen client={createApiClient(base)} hospitalId={hospital} role={role} />);

test('bedCounts counts each status', () => {
  expect(bedCounts([{ status: 'available' }, { status: 'occupied' }, { status: 'available' }])).toEqual({ total: 3, available: 2, occupied: 1, maintenance: 0 });
});

test('the counts match the beds in the table', async () => {
  serve();
  show('nurse');
  const table = await screen.findByRole('table', { name: 'Beds' });
  expect(within(table).getAllByRole('row')).toHaveLength(5);
  expect(screen.getByText('4 beds: 2 free, 1 taken, 1 in maintenance.')).toBeInTheDocument();
});

test('only managers and admins see the add and edit buttons', async () => {
  serve();
  const { unmount } = show('doctor');
  await screen.findByRole('table', { name: 'Equipment' });
  expect(screen.queryByRole('button', { name: 'Add bed' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add equipment' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  expect(screen.queryByRole('button', { name: /out of service|free$/ })).toBeNull();
  unmount();

  show('admin');
  await screen.findByRole('table', { name: 'Equipment' });
  expect(screen.getByRole('button', { name: 'Add bed' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add equipment' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit Ventilator' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Take bed B-1 out of service' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Make bed B-3 free' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /bed B-2/ })).toBeNull();
});

test('adding a bed sends its number and department', async () => {
  serve([
    http.post(`${base}/hospitals/:h/beds`, async ({ request }) => {
      sent.push({ method: 'POST', body: await request.json() });
      return HttpResponse.json(bed('9', 'available'), { status: 201 });
    }),
  ]);
  show('manager');
  await screen.findByRole('table', { name: 'Beds' });
  await userEvent.type(screen.getByLabelText('Bed number'), 'B-9');
  await userEvent.selectOptions(screen.getByLabelText('Bed department'), 'd1');
  await userEvent.click(screen.getByRole('button', { name: 'Add bed' }));
  await screen.findByText('Bed added.');
  expect(sent[0].body).toEqual({ department_id: 'd1', bed_number: 'B-9' });
});

test('taking a bed out of service sends the version', async () => {
  serve([
    http.patch(`${base}/hospitals/:h/beds/:b`, async ({ request }) => {
      sent.push({ method: 'PATCH', body: await request.json() });
      return HttpResponse.json(bed('1', 'maintenance'));
    }),
  ]);
  show('manager');
  await userEvent.click(await screen.findByRole('button', { name: 'Take bed B-1 out of service' }));
  await screen.findByText('Bed taken out of service.');
  expect(sent[0].body).toEqual({ version: 3, status: 'maintenance' });
});

test('adding equipment sends the form', async () => {
  serve([
    http.post(`${base}/hospitals/:h/equipment`, async ({ request }) => {
      sent.push({ method: 'POST', body: await request.json() });
      return HttpResponse.json(gear, { status: 201 });
    }),
  ]);
  show('admin');
  await screen.findByRole('table', { name: 'Equipment' });
  await userEvent.type(screen.getByLabelText('Equipment name'), 'Monitor');
  await userEvent.type(screen.getByLabelText('Equipment type'), 'cardiac');
  await userEvent.selectOptions(screen.getByLabelText('Equipment department'), 'd1');
  await userEvent.click(screen.getByRole('button', { name: 'Add equipment' }));
  await screen.findByText('Equipment added.');
  expect(sent[0].body).toEqual({ department_id: 'd1', name: 'Monitor', equipment_type: 'cardiac' });
});

test('editing equipment sends the version and shows a refusal', async () => {
  serve([
    http.patch(`${base}/hospitals/:h/equipment/:e`, async ({ request }) => {
      sent.push({ method: 'PATCH', body: await request.json() });
      return HttpResponse.json({ message: 'Someone else changed this.' }, { status: 409 });
    }),
  ]);
  show('admin');
  await userEvent.click(await screen.findByRole('button', { name: 'Edit Ventilator' }));
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'maintenance');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Someone else changed this.')).toBeInTheDocument();
  expect(sent[0].body).toEqual({ version: 4, status: 'maintenance', department_id: 'd1' });
});

test('a failed load says so', async () => {
  server.use(
    http.get(`${base}/hospitals/:h/departments`, () => HttpResponse.error()),
    http.get(`${base}/hospitals/:h/beds`, () => HttpResponse.error()),
    http.get(`${base}/hospitals/:h/equipment`, () => HttpResponse.error()),
  );
  show('manager');
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
});

test('making a bed free sends the version', async () => {
  serve([
    http.patch(`${base}/hospitals/:h/beds/:b`, async ({ request }) => {
      sent.push({ method: 'PATCH', body: await request.json() });
      return HttpResponse.json(bed('3', 'available'));
    }),
  ]);
  show('admin');
  await userEvent.click(await screen.findByRole('button', { name: 'Make bed B-3 free' }));
  await screen.findByText(/Bed .*free/);
  expect(sent[0].body).toEqual({ version: 3, status: 'available' });
});

test('cancel closes the edit form', async () => {
  serve();
  show('admin');
  await userEvent.click(await screen.findByRole('button', { name: 'Edit Ventilator' }));
  expect(screen.getByRole('form', { name: 'Edit equipment' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('form', { name: 'Edit equipment' })).toBeNull();
});

test('every page of beds is read', async () => {
  serve([
    http.get(`${base}/hospitals/:h/beds`, ({ request }) => {
      const after = new URL(request.url).searchParams.get('after');
      return after
        ? HttpResponse.json({ items: [bed('2', 'occupied')], next: null })
        : HttpResponse.json({ items: [bed('1', 'available')], next: 'p2' });
    }),
  ]);
  show('nurse');
  expect(await screen.findByText('2 beds: 1 free, 1 taken, 0 in maintenance.')).toBeInTheDocument();
});
