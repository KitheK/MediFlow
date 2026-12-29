import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { AppointmentsScreen } from './AppointmentsScreen';
import { hospitalToUse, toUtc } from './visits';

const base = 'http://fake.test';
const hospital = '019b5a00-0000-7000-8000-000000000001';
const visit = (id: string, status: string, starts_at: string, extra = {}) => ({
  id, version: 2, hospital_id: hospital, procedure_type: 'blood_test', status, starts_at,
  proposed_starts_at: null, how_to_prepare: null, decline_reason: null, ...extra,
});

const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

let current: unknown[] = [];
const serve = (items: unknown[]) => {
  current = items;
  server.use(http.get(`${base}/my/appointments`, () => HttpResponse.json({ items: current, next: null })));
};
const show = (hospitalId: string | null = hospital) => render(<AppointmentsScreen client={createApiClient(base)} hospitalId={hospitalId} />);

test('a request and a confirmed time are in different sections with different words', async () => {
  serve([visit('a', 'requested', '2999-01-01T09:00:00Z'), visit('b', 'confirmed', '2999-02-01T09:00:00Z', { how_to_prepare: 'Do not eat.' })]);
  show();
  const requests = await screen.findByRole('region', { name: 'Requests waiting for the hospital' });
  const booked = screen.getByRole('region', { name: 'Confirmed times' });
  expect(within(requests).getByText('Request, not confirmed')).toBeInTheDocument();
  expect(within(requests).getByText(/not booked until the hospital confirms/)).toBeInTheDocument();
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
  await screen.findByRole('button', { name: 'Send request' });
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
  await screen.findByText(/You asked to move this visit/);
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

test('without a known hospital the request form explains instead of guessing', async () => {
  serve([]);
  show(null);
  expect(await screen.findByText(/can't tell which hospital/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
});

test('the hospital comes from the session, else the newest visit', () => {
  expect(hospitalToUse([visit('a', 'confirmed', 'x')] as never, null)).toBe(hospital);
  expect(hospitalToUse([], 'h')).toBe('h');
  expect(hospitalToUse([visit('a', 'cancelled', 'x', { hospital_id: 'far' }), visit('b', 'confirmed', 'x')] as never, null)).toBe(hospital);
  expect(hospitalToUse([], null)).toBeNull();
});

test('a time that is not a time is not sent', () => {
  expect(toUtc('')).toBeNull();
});
