import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { RecordScreen } from './RecordScreen';
import { describeEntry } from './history';

const base = 'http://fake.test';
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const entry = (id: string, action: string, part: string, fields: string[]) => ({
  id, at: '2026-12-27T10:00:00Z', actor_id: 'a', action, part, record_id: 'r', patient_id: 'p', fields, emergency: false,
});

const show = () =>
  render(
    <MemoryRouter>
      <RecordScreen client={createApiClient(base)} />
    </MemoryRouter>,
  );

test('the history says what was touched without values or staff ids', async () => {
  server.use(http.get(`${base}/my/history`, () => HttpResponse.json({ items: [entry('1', 'changed', 'patients', ['phone']), entry('2', 'viewed', 'allergies', [])], next: null })));
  show();
  expect(await screen.findByText('A change was made to your details (phone)')).toBeInTheDocument();
  expect(screen.getByText('Someone looked at your allergies')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem').map((item) => item.textContent).join(' ')).not.toMatch(/actor|\+000|\ba\b$/);
});

test('older entries load when asked', async () => {
  server.use(
    http.get(`${base}/my/history`, ({ request }) =>
      new URL(request.url).searchParams.get('after')
        ? HttpResponse.json({ items: [entry('2', 'viewed', 'medicines', [])], next: null })
        : HttpResponse.json({ items: [entry('1', 'changed', 'contacts', ['emergency'])], next: 'x' }),
    ),
  );
  show();
  const button = await screen.findByRole('button', { name: 'Show older entries' });
  button.click();
  expect(await screen.findByText('Someone looked at your medicines')).toBeInTheDocument();
  expect(screen.getByText('A change was made to your contacts (emergency contact)')).toBeInTheDocument();
});

test('a later successful older page clears the error', async () => {
  let calls = 0;
  server.use(
    http.get(`${base}/my/history`, ({ request }) => {
      if (!new URL(request.url).searchParams.get('after')) return HttpResponse.json({ items: [entry('1', 'changed', 'contacts', ['emergency'])], next: 'x' });
      calls += 1;
      return calls === 1 ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json({ items: [entry('2', 'viewed', 'medicines', [])], next: null });
    }),
  );
  show();
  await userEvent.click(await screen.findByRole('button', { name: 'Show older entries' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show older entries' }));
  expect(await screen.findByText('Someone looked at your medicines')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('an empty history says so', async () => {
  server.use(http.get(`${base}/my/history`, () => HttpResponse.json({ items: [], next: null })));
  show();
  expect(await screen.findByText('Nothing has happened to your record yet.')).toBeInTheDocument();
});

test('a failed load shows an error, not an empty history', async () => {
  server.use(http.get(`${base}/my/history`, () => HttpResponse.json({}, { status: 500 })));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your history.");
  expect(screen.queryByText('Nothing has happened to your record yet.')).toBeNull();
});

test('an unknown part or action still reads as plain words', () => {
  expect(describeEntry({ id: '1', at: '', action: 'zzz', part: 'zzz', fields: ['zzz'] })).toBe('Something happened to your record (a detail)');
});
