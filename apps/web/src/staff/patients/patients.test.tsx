import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { PatientList } from './PatientList';
import { PatientPage } from './PatientPage';
import { fieldMessages } from './fields';

const base = 'http://fake.test';
const hospital = 'h1';
const patient = {
  id: 'p1', version: 3, first_name: 'Amara', last_name: 'Testwell', birth_date: '1985-03-14', sex: 'female',
  phone: '555-0101', email: null, address: null, insurance_provider: null, insurance_number: null,
  medical_record_number: 'MRN-0001', archived: false, created_at: '2026-12-01T09:00:00Z', changed_at: '2026-12-02T09:00:00Z',
};
const entry = (id: string, kind: string, name: string, status = 'active') => ({
  id, version: 1, patient_id: 'p1', kind, code: { system: 's', value: id }, name, on_date: '2026-12-20', author_id: 'a',
  source: { type: 'staff', name: null }, status, severity: null, dose: null, notes: null, request_id: null, value: null,
  unit: null, normal_range: null, created_at: '2026-12-20T09:00:00Z', changed_at: '2026-12-20T09:00:00Z',
});

let current: Record<string, unknown> = patient;
let sent: { method: string; url: string; body: unknown }[] = [];
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  sent = [];
  current = patient;
});
afterAll(() => server.close());

const record = async (request: Request) => {
  sent.push({ method: request.method, url: new URL(request.url).pathname, body: request.method === 'GET' ? null : await request.clone().json() });
};

function serveRecord(extra: Parameters<typeof server.use> = [] as never) {
  server.use(
    ...extra,
    http.get(`${base}/patients/p1`, () => HttpResponse.json(current)),
    http.get(`${base}/patients/p1/history`, () =>
      HttpResponse.json({ items: [{ id: 'x', action: 'changed', fields: ['phone', 'address'], person_id: 'u', happened_at: '2026-12-26T10:00:00Z' }], next: null })),
    http.get(`${base}/patients/p1/clinical/allergy`, () => HttpResponse.json({ items: [entry('a1', 'allergy', 'Penicillin')], next: null })),
    http.get(`${base}/patients/p1/clinical/medicine`, () =>
      HttpResponse.json({ items: [entry('m1', 'medicine', 'Metformin'), entry('m2', 'medicine', 'Aspirin', 'entered_in_error')], next: null })),
    http.get(`${base}/hospitals/h1/admissions`, () =>
      HttpResponse.json({
        items: [
          { id: 's1', version: 1, hospital_id: 'h1', patient_id: 'p1', bed_id: 'b1', admitted_at: '2026-12-10T08:00:00Z', discharged_at: null, discharge_disposition: null },
          { id: 's2', version: 1, hospital_id: 'h1', patient_id: 'other', bed_id: 'b2', admitted_at: '2026-12-11T08:00:00Z', discharged_at: null, discharge_disposition: null },
        ],
        next: null,
      })),
  );
}

const open = () =>
  render(
    <MemoryRouter initialEntries={['/p1']}>
      <Routes>
        <Route path="/:id" element={<PatientPage client={createApiClient(base)} hospitalId={hospital} />} />
        <Route path="/" element={<p>List page</p>} />
      </Routes>
    </MemoryRouter>,
  );

const list = () =>
  render(
    <MemoryRouter>
      <PatientList client={createApiClient(base)} />
    </MemoryRouter>,
  );

test('field messages explain the refused field and the rule', () => {
  expect(fieldMessages([{ field: 'email', code: 'invalid' }, { field: 'last_name', code: 'required' }])).toEqual({
    email: 'This does not look right. Check it and try again.',
    last_name: 'This is needed.',
  });
});

test('the page shows details, this patient\'s stays, allergies, medicines and recent changes', async () => {
  serveRecord();
  open();
  expect(await screen.findByRole('heading', { level: 1, name: 'Amara Testwell' })).toBeInTheDocument();
  expect(screen.getByText('MRN-0001')).toBeInTheDocument();
  const stays = await screen.findByRole('region', { name: 'Stays' });
  expect(within(stays).getAllByRole('listitem')).toHaveLength(1);
  expect(within(stays).getByText(/still in hospital/)).toBeInTheDocument();
  expect(await screen.findByText('Penicillin')).toBeInTheDocument();
  expect(screen.getByText('Metformin')).toBeInTheDocument();
  expect(screen.getByText(/Aspirin/)).toHaveTextContent('entered in error');
  const changes = await screen.findByRole('region', { name: 'Recent changes' });
  expect(await within(changes).findByText(/^Changed phone, address, 2026-12-26 10:00 UTC$/)).toBeInTheDocument();
});

test('editing sends the loaded version and only what changed', async () => {
  serveRecord([
    http.patch(`${base}/patients/p1`, async ({ request }) => {
      await record(request);
      current = { ...patient, version: 4, phone: '555-0199' };
      return HttpResponse.json(current);
    }),
  ]);
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
  const phone = screen.getByRole('textbox', { name: 'Phone' });
  await userEvent.clear(phone);
  await userEvent.type(phone, '555-0199');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('555-0199')).toBeInTheDocument();
  expect(sent).toEqual([{ method: 'PATCH', url: '/patients/p1', body: { version: 3, phone: '555-0199' } }]);
});

test('a refused field is explained beside the field', async () => {
  serveRecord([
    http.patch(`${base}/patients/p1`, () =>
      HttpResponse.json({ code: 'invalid', message: 'Check the marked fields.', fields: [{ field: 'email', code: 'invalid' }] }, { status: 422 })),
  ]);
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), 'nobody');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  const email = await screen.findByRole('textbox', { name: 'Email' });
  expect(email).toHaveAccessibleDescription('This does not look right. Check it and try again.');
});

test('archiving asks first, says what happens, and sends the version only after confirming', async () => {
  serveRecord([
    http.post(`${base}/patients/p1/archive`, async ({ request }) => {
      await record(request);
      current = { ...patient, version: 4, archived: true };
      return HttpResponse.json(current);
    }),
  ]);
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Archive patient' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveTextContent('kept');
  expect(dialog).toHaveTextContent('hidden from search');
  expect(sent).toEqual([]);

  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep patient' }));
  expect(sent).toEqual([]);

  await userEvent.click(screen.getByRole('button', { name: 'Archive patient' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
  expect(await screen.findByText('Archived')).toBeInTheDocument();
  expect(sent).toEqual([{ method: 'POST', url: '/patients/p1/archive', body: { version: 3 } }]);
  expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
});

test('archiving a patient who is still in a bed shows the server message', async () => {
  serveRecord([
    http.post(`${base}/patients/p1/archive`, () =>
      HttpResponse.json({ code: 'patient_admitted', message: 'This patient is still admitted. Discharge them first.' }, { status: 409 })),
  ]);
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Archive patient' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
  expect(await screen.findByText('This patient is still admitted. Discharge them first.')).toBeInTheDocument();
});

test('searching sends only the filled fields and lists the matches', async () => {
  server.use(
    http.post(`${base}/patients/search`, async ({ request }) => {
      await record(request);
      return HttpResponse.json({
        items: [{ id: 'p1', version: 3, first_name: 'Amara', last_name: 'Testwell', birth_date: '1985-03-14', medical_record_number: 'MRN-0001', archived: false }],
        next: null,
      });
    }),
  );
  list();
  expect(screen.getByText('Search to find a patient.')).toBeInTheDocument();
  await userEvent.type(screen.getByRole('textbox', { name: 'Last name' }), 'Testwell');
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  const link = await screen.findByRole('link', { name: 'Amara Testwell' });
  expect(link).toHaveAttribute('href', '/p1');
  expect(sent[0].body).toEqual({ last_name: 'Testwell', include_archived: false });
});

test('searching with nothing typed explains what to do', async () => {
  list();
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByText('Type at least one thing to search for.')).toBeInTheDocument();
  expect(sent).toEqual([]);
});

test('adding a patient names the missing fields, then registers', async () => {
  server.use(
    http.post(`${base}/patients`, async ({ request }) => {
      await record(request);
      return HttpResponse.json(patient, { status: 201 });
    }),
  );
  list();
  await userEvent.click(screen.getByRole('button', { name: 'Add patient' }));
  const form = within(screen.getByRole('form', { name: 'Add patient' }));
  await userEvent.click(form.getByRole('button', { name: 'Register' }));
  expect(form.getByRole('textbox', { name: 'First name' })).toHaveAccessibleDescription('This is needed.');
  expect(form.getByRole('textbox', { name: 'Last name' })).toHaveAccessibleDescription('This is needed.');
  expect(sent).toEqual([]);

  await userEvent.type(form.getByRole('textbox', { name: 'First name' }), 'Amara');
  await userEvent.type(form.getByRole('textbox', { name: 'Last name' }), 'Testwell');
  await userEvent.type(form.getByLabelText('Date of birth'), '1985-03-14');
  await userEvent.selectOptions(form.getByRole('combobox', { name: 'Sex' }), 'female');
  await userEvent.click(form.getByRole('button', { name: 'Register' }));
  expect(await screen.findByText('Patient registered.')).toBeInTheDocument();
  expect(sent).toEqual([{ method: 'POST', url: '/patients', body: { first_name: 'Amara', last_name: 'Testwell', birth_date: '1985-03-14', sex: 'female' } }]);
});

test('a possible duplicate is explained and can be confirmed', async () => {
  let calls = 0;
  server.use(
    http.post(`${base}/patients`, async ({ request }) => {
      await record(request);
      calls += 1;
      return calls === 1
        ? HttpResponse.json({ code: 'possible_duplicate', message: 'A patient with the same name and birth date exists.' }, { status: 409 })
        : HttpResponse.json(patient, { status: 201 });
    }),
  );
  list();
  await userEvent.click(screen.getByRole('button', { name: 'Add patient' }));
  const form = within(screen.getByRole('form', { name: 'Add patient' }));
  await userEvent.type(form.getByRole('textbox', { name: 'First name' }), 'Amara');
  await userEvent.type(form.getByRole('textbox', { name: 'Last name' }), 'Testwell');
  await userEvent.type(form.getByLabelText('Date of birth'), '1985-03-14');
  await userEvent.selectOptions(form.getByRole('combobox', { name: 'Sex' }), 'female');
  await userEvent.click(form.getByRole('button', { name: 'Register' }));
  expect(await screen.findByText('A patient with the same name and birth date exists.')).toBeInTheDocument();
  await userEvent.click(form.getByRole('button', { name: 'Register anyway' }));
  expect(await screen.findByText('Patient registered.')).toBeInTheDocument();
  expect(sent[1].body).toMatchObject({ confirm_duplicate: true });
});

test('a resolved allergy says resolved', async () => {
  serveRecord([
    http.get(`${base}/patients/p1/clinical/allergy`, () =>
      HttpResponse.json({ items: [entry('a1', 'allergy', 'Penicillin', 'resolved')], next: null })),
  ]);
  open();
  expect(await screen.findByText(/Penicillin/)).toHaveTextContent('resolved');
});

test('moving to another patient drops the old record and form', async () => {
  serveRecord([
    http.get(`${base}/patients/p2`, async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return HttpResponse.json({ ...patient, id: 'p2', version: 7, first_name: 'Bram', last_name: 'Otherwell' });
    }),
    http.get(`${base}/patients/p2/history`, () => HttpResponse.json({ items: [], next: null })),
    http.get(`${base}/patients/p2/clinical/:kind`, () => HttpResponse.json({ items: [], next: null })),
  ]);
  render(
    <MemoryRouter initialEntries={['/p1']}>
      <Link to="/p2">Next patient</Link>
      <Routes>
        <Route path="/:id" element={<PatientPage client={createApiClient(base)} hospitalId={hospital} />} />
      </Routes>
    </MemoryRouter>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
  expect(await screen.findByRole('form', { name: 'Edit details' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('link', { name: 'Next patient' }));
  expect(screen.queryByText('Amara Testwell')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Archive patient' })).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Loading the patient.');
  expect(await screen.findByRole('heading', { level: 1, name: 'Bram Otherwell' })).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Edit details' })).toBeNull();
});

test('a failed search never leaves the patients of the search before it', async () => {
  server.use(http.post(`${base}/patients/search`, () => HttpResponse.json({ items: [patient], next: null })));
  list();
  await userEvent.type(screen.getByLabelText('Last name'), 'Testwell');
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByRole('link', { name: 'Amara Testwell' })).toBeInTheDocument();
  server.use(http.post(`${base}/patients/search`, () => HttpResponse.json({}, { status: 500 })));
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('The search did not work. Try again in a moment.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Amara Testwell' })).toBeNull();
});

test('a patient who cannot be loaded because the server is unreachable is reported', async () => {
  serveRecord([http.get(`${base}/patients/p1`, () => HttpResponse.error())]);
  open();
  expect(await screen.findByRole('alert')).toHaveTextContent('This patient could not be opened.');
});

test('details typed while the server is unreachable stay on the form', async () => {
  serveRecord([http.patch(`${base}/patients/p1`, () => HttpResponse.error())]);
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
  await userEvent.clear(screen.getByLabelText('Last name'));
  await userEvent.type(screen.getByLabelText('Last name'), 'Changed');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/could not reach the server/i)).toBeInTheDocument();
  expect(screen.getByLabelText('Last name')).toHaveValue('Changed');
});
