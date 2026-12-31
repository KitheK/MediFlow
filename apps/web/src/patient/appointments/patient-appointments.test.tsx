import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { AppointmentsScreen } from './AppointmentsScreen';
import { placeName, toUtc } from './visits';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const lakeside = '019b5a00-0000-7000-8000-000000000002';
const names = [{ id: lakeside, title: 'Lakeside', kind: 'clinic' }, { id: hospital, title: 'Riverside Hospital', kind: 'hospital' }];
const visit = (id: string, status: string, starts_at: string, extra = {}) => ({
  id, version: 2, hospital_id: hospital, procedure_type: 'blood_test', status, starts_at,
  proposed_starts_at: null, how_to_prepare: null, decline_reason: null, ...extra,
});

const server = setupServer();
beforeAll(() => server.listen());
beforeEach(() => server.use(http.get(`${base}/my/hospitals`, () => HttpResponse.json({ items: names, next: null }))));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

let current: unknown[] = [];
const serve = (items: unknown[]) => {
  current = items;
  server.use(http.get(`${base}/my/appointments`, () => HttpResponse.json({ items: current, next: null })));
};
const show = () => render(<AppointmentsScreen client={createApiClient(base)} />);

test('a request and a confirmed time are in different sections with different words', async () => {
  serve([visit('a', 'requested', '2999-01-01T09:00:00Z'), visit('b', 'confirmed', '2999-02-01T09:00:00Z', { how_to_prepare: 'Do not eat.' })]);
  show();
  const requests = await screen.findByRole('region', { name: 'Requests waiting for an answer' });
  const booked = screen.getByRole('region', { name: 'Confirmed times' });
  expect(within(requests).getByText('Request, not confirmed')).toBeInTheDocument();
  expect(within(requests).getByText(/not booked until it is confirmed/)).toBeInTheDocument();
  expect(within(booked).getByText('Confirmed')).toBeInTheDocument();
  expect(within(booked).getByText('How to prepare: Do not eat.')).toBeInTheDocument();
  expect(within(booked).queryByText('Request, not confirmed')).toBeNull();
});

test('cancelling asks first and sends nothing until confirmed', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  const cancelled: unknown[] = [];
  server.use(http.post(`${base}/my/appointments/b/cancel`, async ({ request }) => {
    cancelled.push(await request.json());
    current = [visit('b', 'cancelled', '2999-02-01T09:00:00Z')];
    return HttpResponse.json(visit('b', 'cancelled', '2999-02-01T09:00:00Z'));
  }));
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Cancel/ }));
  const dialog = await screen.findByRole('alertdialog');
  expect(within(dialog).getByText('Cancel this appointment?')).toBeInTheDocument();
  expect(cancelled).toEqual([]);
  await userEvent.click(within(dialog).getByRole('button', { name: 'No, keep it' }));
  expect(cancelled).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: /Cancel/ }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yes, cancel it' }));
  await screen.findByRole('region', { name: 'Earlier and cancelled' });
  expect(cancelled).toEqual([{ version: 2 }]);
});

test('a request is sent with the chosen kind and a UTC time', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  const sent: unknown[] = [];
  server.use(http.post(`${base}/my/appointments`, async ({ request }) => {
    sent.push(await request.json());
    return HttpResponse.json(visit('n', 'requested', '2999-03-01T09:00:00Z'), { status: 201 });
  }));
  show();
  await userEvent.selectOptions(await screen.findByLabelText('Kind of visit'), 'vaccination');
  await userEvent.type(screen.getByLabelText('Time you would like'), '2999-03-01T09:00');
  await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent).toEqual([{ hospital_id: hospital, procedure_type: 'vaccination', starts_at: toUtc('2999-03-01T09:00') }]);
});

test('asking to move sends the new time with the version', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  const sent: unknown[] = [];
  server.use(http.post(`${base}/my/appointments/b/move`, async ({ request }) => {
    sent.push(await request.json());
    current = [visit('b', 'moved', '2999-02-01T09:00:00Z', { proposed_starts_at: '2999-02-02T09:00:00Z' })];
    return HttpResponse.json(visit('b', 'moved', '2999-02-01T09:00:00Z', { proposed_starts_at: '2999-02-02T09:00:00Z' }));
  }));
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Ask to move' }));
  await userEvent.type(screen.getByLabelText('New time'), '2999-02-02T09:00');
  await userEvent.click(screen.getByRole('button', { name: 'Send request to move' }));
  await screen.findByText(/You asked to move this visit to/);
  expect(sent).toEqual([{ version: 2, proposed_starts_at: toUtc('2999-02-02T09:00') }]);
});

test('a refused cancel shows the server message', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  server.use(http.post(`${base}/my/appointments/b/cancel`, () => HttpResponse.json({ message: 'Somebody changed this first.' }, { status: 409 })));
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Cancel/ }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yes, cancel it' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Somebody changed this first.');
});

test('a request can be cancelled after asking', async () => {
  const sent: unknown[] = [];
  serve([visit('a', 'requested', '2999-01-01T09:00:00Z')]);
  server.use(http.post(`${base}/my/appointments/a/cancel`, async ({ request }) => {
    sent.push(await request.json());
    current = [];
    return HttpResponse.json(visit('a', 'cancelled', '2999-01-01T09:00:00Z'));
  }));
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Cancel/ }));
  expect(sent).toEqual([]);
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yes, cancel it' }));
  await waitFor(() => expect(sent).toEqual([{ version: 2 }]));
});

test('a failed load says so', async () => {
  server.use(http.get(`${base}/my/appointments`, () => HttpResponse.json({}, { status: 500 })));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your visits.");
});

const sentRequests = () => {
  const sent: { hospital_id: string }[] = [];
  server.use(http.post(`${base}/my/appointments`, async ({ request }) => {
    sent.push((await request.json()) as { hospital_id: string });
    return HttpResponse.json(visit('n', 'requested', '2999-03-01T09:00:00Z'), { status: 201 });
  }));
  return sent;
};
const fillIn = async () => {
  await userEvent.selectOptions(await screen.findByLabelText('Kind of visit'), 'vaccination');
  await userEvent.type(screen.getByLabelText('Time you would like'), '2999-03-01T09:00');
};

test('a first request goes to the clinic the patient picks by name', async () => {
  serve([]);
  const sent = sentRequests();
  show();
  await fillIn();
  await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose the hospital or clinic, the kind of visit and a time.');
  expect(sent).toEqual([]);
  await userEvent.selectOptions(screen.getByLabelText('Hospital or clinic'), 'Lakeside (clinic)');
  await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(sent.map((one) => one.hospital_id)).toEqual([lakeside]));
});

test('the hospital list is read to its last page', async () => {
  serve([]);
  server.use(http.get(`${base}/my/hospitals`, ({ request }) =>
    HttpResponse.json(new URL(request.url).searchParams.get('after') ? { items: [names[1]], next: null } : { items: [names[0]], next: 'more' })));
  show();
  const choice = await screen.findByLabelText('Hospital or clinic');
  expect(within(choice).getAllByRole('option').map((option) => option.textContent)).toEqual(['Choose', 'Lakeside (clinic)', 'Riverside Hospital']);
});

test('when the only visit is cancelled, its hospital stays chosen and a new request can be sent', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  const sent = sentRequests();
  server.use(http.post(`${base}/my/appointments/b/cancel`, () => {
    current = [visit('b', 'cancelled', '2999-02-01T09:00:00Z')];
    return HttpResponse.json(current[0] as object);
  }));
  show();
  await userEvent.click(await screen.findByRole('button', { name: /Cancel/ }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yes, cancel it' }));
  await screen.findByRole('region', { name: 'Earlier and cancelled' });
  expect(screen.getByLabelText('Hospital or clinic')).toHaveValue(hospital);
  await fillIn();
  await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(sent.map((one) => one.hospital_id)).toEqual([hospital]));
});

test('a visit the patient asked to move stays confirmed at its original time', async () => {
  serve([visit('m', 'moved', '2999-01-01T09:00:00Z', { proposed_starts_at: '2999-01-09T09:00:00Z', how_to_prepare: 'Do not eat.' })]);
  show();
  const booked = within(await screen.findByRole('region', { name: 'Confirmed times' }));
  expect(booked.getByText(/ 1 January 2999, /)).toBeInTheDocument();
  expect(booked.getByText('Confirmed')).toBeInTheDocument();
  expect(booked.getByText('How to prepare: Do not eat.')).toBeInTheDocument();
  expect(booked.getByText(/asked to move this visit to .* 9 January 2999.*Come at the time above unless the new one is confirmed/)).toBeInTheDocument();
  expect(screen.queryByText('You have no confirmed appointment.')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Requests waiting for an answer' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Cancel|Ask to move/ })).toBeNull();
});

test('after somebody else changed a visit, the newest version is sent next', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  const sent: unknown[] = [];
  server.use(http.post(`${base}/my/appointments/b/cancel`, async ({ request }) => {
    sent.push(await request.json());
    current = [visit('b', 'confirmed', '2999-02-01T09:00:00Z', { version: 3 })];
    return HttpResponse.json({ message: 'Somebody changed this first.' }, { status: 409 });
  }));
  show();
  for (let round = 0; round < 2; round += 1) {
    await userEvent.click(await screen.findByRole('button', { name: /Cancel/ }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yes, cancel it' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  }
  expect(sent).toEqual([{ version: 2 }, { version: 3 }]);
  expect(screen.getByRole('alert')).toHaveTextContent('Somebody changed this first.');
});

test('each visit says which place it is at', async () => {
  serve([visit('a', 'confirmed', '2999-01-01T09:00:00Z', { hospital_id: lakeside })]);
  show();
  expect(await screen.findByText('Blood test at Lakeside (clinic)')).toBeInTheDocument();
});

test('without the hospital list, visits still show and a new request waits', async () => {
  serve([visit('b', 'confirmed', '2999-02-01T09:00:00Z')]);
  server.use(http.get(`${base}/my/hospitals`, () => HttpResponse.json({}, { status: 500 })));
  show();
  expect(await screen.findByText(/couldn't load the hospitals and clinics/)).toBeInTheDocument();
  expect(screen.getByText('Blood test')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
});

test('the kind is written out unless the name already says it', () => {
  expect(placeName({ id: 'a', title: 'Riverside Clinic', kind: 'clinic' })).toBe('Riverside Clinic');
  expect(placeName({ id: 'b', title: 'Clinic Road', kind: 'hospital' })).toBe('Clinic Road (hospital)');
});

test('a reason for saying no names no hospital', async () => {
  serve([visit('c', 'cancelled', '2999-01-01T09:00:00Z', { hospital_id: lakeside, decline_reason: 'No nurse that day.' })]);
  show();
  expect(await screen.findByText('Reason given: No nurse that day.')).toBeInTheDocument();
});

test('a time that is not a time is not sent', () => {
  expect(toUtc('')).toBeNull();
});
