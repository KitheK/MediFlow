import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { DetailsScreen } from './DetailsScreen';

const base = 'http://fake.test';
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const mine = (over = {}) => ({
  version: 1, first_name: 'Amara', last_name: 'Testwell', birth_date: '1990-05-04', sex: 'female',
  phone: '+000 555 0101', email: 'amara@example.test', address: '1 Test Road', insurance_provider: 'Made Up Cover',
  insurance_number: 'MU-1', changed_at: '2026-12-26T10:00:00Z', ...over,
});

function serve(history: () => Record<string, unknown> = () => ({ items: [], next: null })) {
  server.use(
    http.get(`${base}/my/patient`, () => HttpResponse.json(mine())),
    http.get(`${base}/my/history`, () => HttpResponse.json(history())),
    http.get(`${base}/my/contacts`, () => HttpResponse.json({ items: [], next: null })),
  );
}

const show = () =>
  render(
    <MemoryRouter>
      <DetailsScreen client={createApiClient(base)} />
    </MemoryRouter>,
  );

test('name, birth date and insurance are read-only and say how to correct them', async () => {
  serve();
  show();
  expect(await screen.findByText('Amara Testwell')).toBeInTheDocument();
  expect(screen.getByText('female')).toBeInTheDocument();
  expect(screen.getByText('4 May 1990')).toBeInTheDocument();
  expect(screen.getByText('Made Up Cover')).toBeInTheDocument();
  expect(screen.getByText(/reception desk/)).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: /name|birth|insurance/i })).toBeNull();
});

test('a phone change saves at once with only the changed field and the version, then the history reloads', async () => {
  let body: unknown;
  let entries = [] as unknown[];
  serve(() => ({ items: entries, next: null }));
  server.use(
    http.patch(`${base}/my/patient`, async ({ request }) => {
      body = await request.json();
      entries = [{ id: 'h1', at: '2026-12-28T10:00:00Z', actor_id: 'a', action: 'changed', part: 'patients', record_id: 'r', patient_id: 'p', fields: ['phone'], emergency: false }];
      return HttpResponse.json(mine({ version: 2, phone: '+000 555 0199' }));
    }),
  );
  show();
  const phone = await screen.findByRole("textbox", { name: "Phone" });
  await userEvent.clear(phone);
  await userEvent.type(phone, '+000 555 0199');
  await userEvent.click(screen.getByRole('button', { name: 'Save my details' }));
  expect(await screen.findByText('A change was made to your details (phone)')).toBeInTheDocument();
  expect(body).toEqual({ version: 1, phone: '+000 555 0199' });
  expect(screen.getAllByRole('status').some((node) => node.textContent === 'Saved.')).toBe(true);
});

test('a refused save shows the server message and keeps what was typed', async () => {
  serve();
  server.use(http.patch(`${base}/my/patient`, () => HttpResponse.json({ code: 'outdated_version', message: 'Somebody else changed this. Open it again, then make your change.' }, { status: 409 })));
  show();
  const address = await screen.findByRole('textbox', { name: 'Address' });
  await userEvent.clear(address);
  await userEvent.type(address, '2 New Road');
  await userEvent.click(screen.getByRole('button', { name: 'Save my details' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Somebody else changed this.');
  expect(address).toHaveValue('2 New Road');
});

test('saving without a change sends nothing', async () => {
  serve();
  let sent = false;
  server.use(http.patch(`${base}/my/patient`, () => { sent = true; return HttpResponse.json(mine()); }));
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Save my details' }));
  expect(await screen.findByText('Nothing to save.')).toBeInTheDocument();
  expect(sent).toBe(false);
});

test('a failed load shows an error', async () => {
  server.use(http.get(`${base}/my/patient`, () => HttpResponse.json({}, { status: 500 })));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your details.");
});

test('a lost connection while saving shows a message and frees the button', async () => {
  let historyCalls = 0;
  serve(() => { historyCalls += 1; return { items: [], next: null }; });
  server.use(http.patch(`${base}/my/patient`, () => HttpResponse.error()));
  show();
  const phone = await screen.findByRole('textbox', { name: 'Phone' });
  await userEvent.clear(phone);
  await userEvent.type(phone, '+000 555 0100');
  await userEvent.click(screen.getByRole('button', { name: 'Save my details' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("MediFlow couldn't be reached");
  expect(screen.getByRole('button', { name: 'Save my details' })).toBeEnabled();
  expect(historyCalls).toBe(2);
});

const contact = (over = {}) => ({
  id: 'c1', version: 1, name: 'Kofi Testwell', relationship: 'spouse', phone: '+000 555 0102', email: null, emergency: false, ...over,
});

test('a contact change saves at once with only the changed field and the version, then the history reloads', async () => {
  let body: unknown;
  let historyCalls = 0;
  serve(() => { historyCalls += 1; return { items: [], next: null }; });
  server.use(
    http.get(`${base}/my/contacts`, () => HttpResponse.json({ items: [contact()], next: null })),
    http.patch(`${base}/my/contacts/c1`, async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(contact({ version: 2, emergency: true }));
    }),
  );
  show();
  expect(await screen.findByText('Kofi Testwell (spouse)')).toBeInTheDocument();
  const before = historyCalls;
  await userEvent.click(screen.getByRole('checkbox', { name: 'Emergency contact' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save Kofi Testwell' }));
  expect(await screen.findByText('Saved Kofi Testwell.')).toBeInTheDocument();
  expect(body).toEqual({ version: 1, emergency: true });
  await waitFor(() => expect(historyCalls).toBeGreaterThan(before));
});

test('a refused contact save shows the server message and keeps what was typed', async () => {
  serve();
  server.use(
    http.get(`${base}/my/contacts`, () => HttpResponse.json({ items: [contact()], next: null })),
    http.patch(`${base}/my/contacts/c1`, () => HttpResponse.json({ code: 'outdated_version', message: 'Somebody else changed this. Open it again, then make your change.' }, { status: 409 })),
  );
  show();
  const email = await screen.findByRole('textbox', { name: 'Email for Kofi Testwell' });
  await userEvent.type(email, 'kofi@example.test');
  await userEvent.click(screen.getByRole('button', { name: 'Save Kofi Testwell' }));
  expect(await screen.findByText(/Somebody else changed this/)).toBeInTheDocument();
  expect(email).toHaveValue('kofi@example.test');
});

test('a patient with no contacts sees a line saying so', async () => {
  serve();
  server.use(http.get(`${base}/my/contacts`, () => HttpResponse.json({ items: [], next: null })));
  show();
  expect(await screen.findByText('No contacts are on file.')).toBeInTheDocument();
});
