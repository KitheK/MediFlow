import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { HomeScreen } from './HomeScreen';
import { nextAppointment, statusNote, waitingTreatments } from './home';

const base = 'http://fake.test';
const soon = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const treatment = (id: string, status: string, summary: string) => ({ id, version: 1, status, summary, answers: [] });
const visit = (id: string, status: string, starts_at: string) => ({ id, version: 1, status, starts_at, procedure_type: 'blood_test', how_to_prepare: null });

const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function serve(treatments: unknown[], appointments: unknown[], extra: Parameters<typeof server.use> = [] as never) {
  server.use(
    ...extra,
    http.get(`${base}/my/treatments`, () => HttpResponse.json({ items: treatments, next: null })),
    http.get(`${base}/my/appointments`, () => HttpResponse.json({ items: appointments, next: null })),
  );
}

const show = () =>
  render(
    <MemoryRouter>
      <HomeScreen client={createApiClient(base)} firstName="Alice" />
    </MemoryRouter>,
  );

const answer = (by: string, choice: string | null) => ({ id: by, by, choice, note: 'x', created_at: '2026-12-26T12:00:00Z' });

test('a question the doctor has replied to is waiting for the patient again', async () => {
  const asked = { ...treatment('1', 'question', 'Still with the doctor.'), answers: [answer('patient', 'question')] };
  const replied = { ...treatment('2', 'question', 'The doctor replied.'), answers: [answer('patient', 'question'), answer('doctor', null)] };
  const accepted = { ...treatment('3', 'accepted', 'Settled.'), answers: [answer('patient', 'accepted'), answer('doctor', null)] };
  serve([asked, replied, accepted], []);
  show();
  expect(await screen.findByText('The doctor replied.')).toBeInTheDocument();
  expect(screen.queryByText('Still with the doctor.')).toBeNull();
  expect(screen.queryByText('Settled.')).toBeNull();
});

test('proposed treatments are waiting for an answer', () => {
  const list = [treatment('1', 'accepted', 'a'), treatment('2', 'proposed', 'b'), treatment('3', 'question', 'c')] as never;
  expect(waitingTreatments(list).map((t) => t.id)).toEqual(['2']);
});

test('the next appointment is the soonest one that is still ahead and not cancelled', () => {
  const list = [
    visit('past', 'confirmed', soon(-2)),
    visit('cancelled', 'cancelled', soon(1)),
    visit('later', 'confirmed', soon(9)),
    visit('sooner', 'requested', soon(3)),
  ] as never;
  expect(nextAppointment(list, new Date())?.id).toBe('sooner');
});

test('a question that is waiting comes before the next appointment', async () => {
  serve([treatment('1', 'proposed', 'A course of physiotherapy.')], [visit('a', 'confirmed', soon(2))]);
  show();
  await screen.findByText('A course of physiotherapy.');
  const waiting = screen.getByRole('region', { name: 'Waiting for your answer' });
  const next = screen.getByRole('region', { name: 'Next appointment' });
  expect(waiting.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(waiting).getByRole('link', { name: 'Read and answer' })).toHaveAttribute('href', '/patient/decisions');
  expect(screen.getByRole('heading', { level: 1, name: 'Hello Alice' })).toBeInTheDocument();
});

test('every waiting question is shown, not only the first', async () => {
  serve([treatment('1', 'proposed', 'First one.'), treatment('2', 'proposed', 'Second one.')], []);
  show();
  expect(await screen.findByText('First one.')).toBeInTheDocument();
  expect(screen.getByText('Second one.')).toBeInTheDocument();
});

test('a later page of treatments is read too', async () => {
  server.use(
    http.get(`${base}/my/treatments`, ({ request }) =>
      new URL(request.url).searchParams.get('after') === 'c1'
        ? HttpResponse.json({ items: [treatment('2', 'proposed', 'On page two.')], next: null })
        : HttpResponse.json({ items: [treatment('1', 'accepted', 'Done.')], next: 'c1' })),
    http.get(`${base}/my/appointments`, () => HttpResponse.json({ items: [], next: null })),
  );
  show();
  expect(await screen.findByText('On page two.')).toBeInTheDocument();
});

test('with nothing waiting there is no waiting section', async () => {
  serve([treatment('1', 'accepted', 'x')], [visit('a', 'confirmed', soon(2))]);
  show();
  await screen.findByRole('region', { name: 'Next appointment' });
  expect(screen.queryByRole('region', { name: 'Waiting for your answer' })).toBeNull();
  expect(screen.getByText('Blood test')).toBeInTheDocument();
});

test('with no appointment ahead it says so and offers a request', async () => {
  serve([], []);
  show();
  expect(await screen.findByText('No appointment is booked.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Request an appointment' })).toHaveAttribute('href', '/patient/appointments');
});

test('a failed load says so instead of showing an empty home', async () => {
  server.use(http.get(`${base}/my/treatments`, () => HttpResponse.json({}, { status: 500 })), http.get(`${base}/my/appointments`, () => HttpResponse.json({ items: [], next: null })));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your page.");
  expect(screen.queryByText('No appointment is booked.')).toBeNull();
});

test('every page is read, even past twenty', async () => {
  server.use(
    http.get(`${base}/my/treatments`, ({ request }) => {
      const after = Number(new URL(request.url).searchParams.get('after') ?? 0);
      return after === 24
        ? HttpResponse.json({ items: [treatment('last', 'proposed', 'On the last page.')], next: null })
        : HttpResponse.json({ items: [treatment(`t${after}`, 'accepted', 'x')], next: String(after + 1) });
    }),
    http.get(`${base}/my/appointments`, () => HttpResponse.json({ items: [], next: null })),
  );
  show();
  expect(await screen.findByText('On the last page.')).toBeInTheDocument();
});

test('a visit the patient asked to move says a move is waiting', () => {
  expect(statusNote('moved')).toBe('You asked to move this visit. Waiting for the hospital to confirm.');
});

test('visits are ordered by their real time, including fractional seconds', () => {
  const list = [visit('b', 'confirmed', '2999-01-01T10:00:00.5Z'), visit('a', 'confirmed', '2999-01-01T10:00:00Z')] as never;
  expect(nextAppointment(list, new Date())?.id).toBe('a');
});

test('the action controls can shrink and wrap so they never outgrow a 320 pixel screen', () => {
  const css = readFileSync(join(__dirname, 'home.css'), 'utf8');
  const action = css.match(/\.mf-home-action \{[^}]*\}/)?.[0] ?? '';
  expect(action).toContain('max-width: 100%');
  expect(action).toContain('overflow-wrap: anywhere');
});
