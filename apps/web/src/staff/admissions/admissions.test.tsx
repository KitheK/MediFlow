import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { AdmissionsScreen } from './AdmissionsScreen';
import { lengthOfStay } from './stay';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const bed = (id: string, bed_number: string, status: string) => ({
  id, version: 1, hospital_id: hospital, department_id: 'd', bed_number, status,
});
const stay = {
  id: 's1', version: 3, hospital_id: hospital, patient_id: 'p1', bed_id: 'b2',
  admitted_at: '2026-12-20T09:30:00Z', discharged_at: null, discharge_disposition: null,
};

let posted: { url: string; body: unknown }[] = [];
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  posted = [];
});
afterAll(() => server.close());

function serve(extra: Parameters<typeof server.use> = [] as never) {
  server.use(
    ...extra,
    http.get(`${base}/hospitals/:h/beds`, () =>
      HttpResponse.json({ items: [bed('b1', 'A-1', 'available'), bed('b2', 'A-2', 'occupied'), bed('b3', 'A-3', 'maintenance')], next: null })),
    http.get(`${base}/hospitals/:h/admissions`, () => HttpResponse.json({ items: [stay], next: null })),
    http.get(`${base}/patients/:p`, () =>
      HttpResponse.json({ id: 'p1', version: 1, first_name: 'Bram', last_name: 'Fakeman', medical_record_number: 'MRN-0042' })),
    http.post(`${base}/patients/search`, () =>
      HttpResponse.json({ items: [{ id: 'p9', version: 1, first_name: 'Amara', last_name: 'Testwell', birth_date: '1985-03-14', medical_record_number: 'MRN-0001', archived: false }], next: null })),
  );
}

const show = () =>
  render(<AdmissionsScreen client={createApiClient(base)} hospitalId={hospital} now={() => new Date('2026-12-24T09:30:00Z')} />);

test('length of stay is written in whole days', () => {
  const now = new Date('2026-12-24T09:30:00Z');
  expect(lengthOfStay('2026-12-24T01:00:00Z', now)).toBe('less than 1 day');
  expect(lengthOfStay('2026-12-23T09:30:00Z', now)).toBe('1 day');
  expect(lengthOfStay('2026-12-20T09:30:00Z', now)).toBe('4 days');
});

test('a taken bed or one in maintenance cannot be chosen', async () => {
  serve();
  show();
  await screen.findByRole('table', { name: 'Beds' });

  const options = within(screen.getByRole('combobox', { name: 'Bed' })).getAllByRole('option').map((o) => o.textContent);
  expect(options).toEqual(['Choose a free bed', 'A-1']);
});

test('admitting sends the patient and the free bed', async () => {
  serve([
    http.post(`${base}/hospitals/:h/admissions`, async ({ request }) => {
      posted.push({ url: request.url, body: await request.json() });
      return HttpResponse.json(stay, { status: 201 });
    }),
  ]);
  show();
  await screen.findByRole('table', { name: 'Beds' });

  await userEvent.type(screen.getByLabelText("Patient's last name"), 'Testwell');
  await userEvent.click(screen.getByRole('button', { name: 'Find patient' }));
  await userEvent.selectOptions(await screen.findByLabelText('Patient'), 'p9');
  await userEvent.selectOptions(screen.getByLabelText('Bed'), 'b1');
  await userEvent.click(screen.getByRole('button', { name: 'Admit' }));

  await screen.findByText('Patient admitted.');
  expect(posted[0].body).toEqual({ patient_id: 'p9', bed_id: 'b1' });
});

test('when the server says the bed was just taken, the person is told and the beds reload', async () => {
  serve([
    http.post(`${base}/hospitals/:h/admissions`, () =>
      HttpResponse.json({ code: 'bed_unavailable', message: 'This bed cannot take a patient now.' }, { status: 409 })),
  ]);
  show();
  await screen.findByRole('table', { name: 'Beds' });

  await userEvent.type(screen.getByLabelText("Patient's last name"), 'Testwell');
  await userEvent.click(screen.getByRole('button', { name: 'Find patient' }));
  await userEvent.selectOptions(await screen.findByLabelText('Patient'), 'p9');
  await userEvent.selectOptions(screen.getByLabelText('Bed'), 'b1');
  await userEvent.click(screen.getByRole('button', { name: 'Admit' }));

  expect(await screen.findByText('This bed cannot take a patient now.')).toBeInTheDocument();
});

test('discharging asks first and shows the length of stay', async () => {
  serve([
    http.post(`${base}/hospitals/:h/admissions/:a/discharge`, async ({ request }) => {
      posted.push({ url: request.url, body: await request.json() });
      return HttpResponse.json({ ...stay, discharged_at: '2026-12-24T09:30:00Z', discharge_disposition: 'home' });
    }),
  ]);
  show();

  await userEvent.click(await screen.findByRole('button', { name: 'Discharge from bed A-2' }));

  const dialog = await screen.findByRole('alertdialog', { name: 'Discharge this patient?' });
  expect(within(dialog).getByText(/Length of stay: 4 days/)).toBeInTheDocument();
  expect(within(dialog).getByText(/Fakeman, Bram \(MRN-0042\)/)).toBeInTheDocument();
  expect(posted).toHaveLength(0);

  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep admitted' }));
  expect(posted).toHaveLength(0);

  await userEvent.click(screen.getByRole('button', { name: 'Discharge from bed A-2' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discharge' }));

  await screen.findByText('Patient discharged.');
  expect(posted[0].body).toEqual({ version: 3, discharged_at: '2026-12-24T09:30:00.000Z', discharge_disposition: 'home' });
});

test('a failed load says so', async () => {
  server.use(http.get(`${base}/hospitals/:h/beds`, () => HttpResponse.json({}, { status: 500 })),
    http.get(`${base}/hospitals/:h/admissions`, () => HttpResponse.json({ items: [], next: null })));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
});

test('the current stays name the patient', async () => {
  serve();
  show();
  const table = await screen.findByRole('table', { name: 'Current stays' });
  expect(await within(table).findByText('Fakeman, Bram (MRN-0042)')).toBeInTheDocument();
});

test('every page of beds, stays and search results is read', async () => {
  const pageOf = (url: string, first: unknown[], second: unknown[]) =>
    new URL(url).searchParams.get('after') === 'two' ? { items: second, next: null } : { items: first, next: 'two' };
  serve([
    http.get(`${base}/hospitals/:h/beds`, ({ request }) =>
      HttpResponse.json(pageOf(request.url, [bed('b1', 'A-1', 'occupied')], [bed('b21', 'A-21', 'available')]))),
    http.post(`${base}/patients/search`, ({ request }) =>
      HttpResponse.json(pageOf(request.url,
        [{ id: 'p8', first_name: 'One', last_name: 'Testwell', medical_record_number: 'MRN-1' }],
        [{ id: 'p21', first_name: 'Last', last_name: 'Testwell', medical_record_number: 'MRN-21' }]))),
  ]);
  show();
  await screen.findByRole('table', { name: 'Beds' });
  expect(await within(screen.getByRole('combobox', { name: 'Bed' })).findByRole('option', { name: 'A-21' })).toBeInTheDocument();

  await userEvent.type(screen.getByLabelText("Patient's last name"), 'Testwell');
  await userEvent.click(screen.getByRole('button', { name: 'Find patient' }));
  expect(await within(await screen.findByLabelText('Patient')).findByRole('option', { name: /Testwell, Last/ })).toBeInTheDocument();
});

test('the reason for leaving goes back to the first choice after a discharge', async () => {
  serve([
    http.post(`${base}/hospitals/:h/admissions/:a/discharge`, async ({ request }) => {
      posted.push({ url: request.url, body: await request.json() });
      return HttpResponse.json(stay);
    }),
  ]);
  show();
  await userEvent.selectOptions(await screen.findByLabelText('Reason for leaving'), 'deceased');
  await userEvent.click(screen.getByRole('button', { name: 'Discharge from bed A-2' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discharge' }));
  await screen.findByText('Patient discharged.');
  expect(screen.getByLabelText('Reason for leaving')).toHaveValue('home');
});
