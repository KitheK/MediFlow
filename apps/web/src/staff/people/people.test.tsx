import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { PeopleScreen } from './PeopleScreen';
import { filterByJob } from './roles';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const department = { id: 'd1', version: 1, hospital_id: hospital, name: 'Cardiology ward', department_type: 'cardiology', total_beds: 10, available_beds: 4 };
const member = (id: string, first_name: string, role: string) => ({
  id, version: 2, hospital_id: hospital, department_id: 'd1', employee_code: `E-${id}`, first_name, last_name: 'Testwell',
  role, specialization: null, hire_date: '2024-01-05', is_active: true,
});

let sent: { method: string; url: string; body: unknown }[] = [];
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
    http.get(`${base}/hospitals/:h/staff`, () =>
      HttpResponse.json({ items: [member('1', 'Amara', 'doctor'), member('2', 'Bram', 'nurse'), member('3', 'Cleo', 'doctor')], next: null })),
  );
}

const show = (role: string) => render(<PeopleScreen client={createApiClient(base)} hospitalId={hospital} role={role} />);

test('filterByJob keeps only the chosen job', () => {
  const all = [{ role: 'doctor' }, { role: 'nurse' }];
  expect(filterByJob(all, '')).toHaveLength(2);
  expect(filterByJob(all, 'doctor')).toEqual([{ role: 'doctor' }]);
});

test('staff can be filtered by job, including doctors', async () => {
  serve();
  show('nurse');
  const table = await screen.findByRole('table', { name: 'Staff' });
  expect(within(table).getAllByRole('row')).toHaveLength(4);

  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filter by job' }), 'doctor');
  const rows = within(screen.getByRole('table', { name: 'Staff' })).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(screen.queryByText('Testwell, Bram')).toBeNull();
  expect(screen.getByText('Testwell, Amara')).toBeInTheDocument();
});

test('departments show their free beds', async () => {
  serve();
  show('nurse');
  const table = await screen.findByRole('table', { name: 'Departments' });
  expect(within(table).getByText('4 of 10')).toBeInTheDocument();
});

test('only managers and admins see the add and edit buttons', async () => {
  serve();
  const { unmount } = show('doctor');
  await screen.findByRole('table', { name: 'Staff' });
  expect(screen.queryByRole('button', { name: 'Add staff member' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add department' })).toBeNull();
  unmount();

  show('manager');
  await screen.findByRole('table', { name: 'Staff' });
  expect(screen.getByRole('button', { name: 'Add staff member' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add department' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^Edit / })).toHaveLength(3);
});

test('adding a department sends its name and type', async () => {
  serve([
    http.post(`${base}/hospitals/:h/departments`, async ({ request }) => {
      sent.push({ method: 'POST', url: request.url, body: await request.json() });
      return HttpResponse.json(department, { status: 201 });
    }),
  ]);
  show('admin');
  await screen.findByRole('table', { name: 'Departments' });
  await userEvent.type(screen.getByLabelText('Department name'), 'Surgery east');
  await userEvent.selectOptions(screen.getByLabelText('Department type'), 'surgery');
  await userEvent.click(screen.getByRole('button', { name: 'Add department' }));
  await screen.findByText('Department added.');
  expect(sent[0].body).toEqual({ name: 'Surgery east', department_type: 'surgery' });
});

test('adding a staff member sends the form and closes it', async () => {
  serve([
    http.post(`${base}/hospitals/:h/staff`, async ({ request }) => {
      sent.push({ method: 'POST', url: request.url, body: await request.json() });
      return HttpResponse.json({ ...member('9', 'Dara', 'nurse'), salary: null }, { status: 201 });
    }),
  ]);
  show('manager');
  await screen.findByRole('table', { name: 'Staff' });
  await userEvent.click(screen.getByRole('button', { name: 'Add staff member' }));
  await userEvent.type(screen.getByLabelText('Employee code'), 'E-9');
  await userEvent.type(screen.getByLabelText('First name'), 'Dara');
  await userEvent.type(screen.getByLabelText('Last name'), 'Testwell');
  await userEvent.type(screen.getByLabelText('Hire date'), '2025-02-03');
  await userEvent.selectOptions(screen.getByLabelText('Job'), 'nurse');
  await userEvent.selectOptions(screen.getByLabelText('Department'), 'd1');
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
  await screen.findByText('Staff member added.');
  expect(sent[0].body).toMatchObject({ employee_code: 'E-9', first_name: 'Dara', role: 'nurse', department_id: 'd1', hire_date: '2025-02-03' });
  expect(screen.queryByRole('form', { name: 'Add staff member' })).toBeNull();
});

test('editing sends the version and shows a refusal', async () => {
  serve([
    http.patch(`${base}/hospitals/:h/staff/:s`, async ({ request }) => {
      sent.push({ method: 'PATCH', url: request.url, body: await request.json() });
      return HttpResponse.json({ message: 'Someone else changed this person.' }, { status: 409 });
    }),
  ]);
  show('admin');
  await screen.findByRole('table', { name: 'Staff' });
  await userEvent.click(screen.getByRole('button', { name: 'Edit Bram Testwell' }));
  await userEvent.selectOptions(screen.getByLabelText('Job'), 'technician');
  await userEvent.click(screen.getByLabelText('Currently working'));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Someone else changed this person.')).toBeInTheDocument();
  expect(sent[0].body).toMatchObject({ version: 2, role: 'technician', is_active: false });
});

test('a failed load says so', async () => {
  server.use(http.get(`${base}/hospitals/:h/departments`, () => HttpResponse.json({}, { status: 500 })));
  server.use(http.get(`${base}/hospitals/:h/staff`, () => HttpResponse.json({}, { status: 500 })));
  show('admin');
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
});

test('a failed load shows the load error', async () => {
  server.use(
    http.get(`${base}/hospitals/:h/departments`, () => HttpResponse.error()),
    http.get(`${base}/hospitals/:h/staff`, () => HttpResponse.error()),
  );
  show('manager');
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
});
