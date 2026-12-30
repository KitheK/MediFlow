import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createApiClient } from 'api-client';
import { DecisionsScreen } from './DecisionsScreen';
import { needsAnswer, sortWaitingFirst, yourAnswer, type Answer } from './decisions';

const base = 'http://fake.test';
const make = (id: string, status: string, summary: string, answers: Answer[] = [], version = 1) => ({ id, version, status, summary, answers });
const entry = (by: string, choice: string | null, note: string | null = null) => ({ id: by + choice, by, choice, note });

const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const serve = (items: unknown[]) => server.use(http.get(`${base}/my/treatments`, () => HttpResponse.json({ items, next: null })));
const show = () => render(<DecisionsScreen client={createApiClient(base)} />);

test('accept, ask and decline are on the screen together and look the same', async () => {
  serve([make('1', 'proposed', 'Physiotherapy.')]);
  show();
  const accept = await screen.findByRole('button', { name: 'Accept' });
  const ask = screen.getByRole('button', { name: 'Ask a question' });
  const decline = screen.getByRole('button', { name: 'Decline' });
  expect(accept.getAttribute('data-variant')).toBe(ask.getAttribute('data-variant'));
  expect(ask.getAttribute('data-variant')).toBe(decline.getAttribute('data-variant'));
});

test('the page says an answer is not a signed consent form', async () => {
  serve([]);
  show();
  expect(await screen.findByText(/not a signed consent form/)).toBeInTheDocument();
  expect(await screen.findByText('Nothing has been suggested to you.')).toBeInTheDocument();
});

test('accepting sends the version and shows the new answer, and it can be changed again', async () => {
  serve([make('1', 'proposed', 'Physiotherapy.')]);
  const bodies: unknown[] = [];
  server.use(
    http.post(`${base}/my/treatments/1/answers`, async ({ request }) => {
      const body = (await request.json()) as { choice: string };
      bodies.push(body);
      const status = body.choice;
      return HttpResponse.json(make('1', status, 'Physiotherapy.', [entry('patient', body.choice)], bodies.length + 1), { status: 201 });
    }),
  );
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('You accepted this.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
  expect(await screen.findByText('You declined this.')).toBeInTheDocument();
  expect(bodies).toEqual([{ version: 1, choice: 'accepted' }, { version: 2, choice: 'declined' }]);
});

test('a question needs words and sends them as the note', async () => {
  serve([make('1', 'proposed', 'Physiotherapy.')]);
  let sent: unknown;
  server.use(
    http.post(`${base}/my/treatments/1/answers`, async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json(make('1', 'question', 'Physiotherapy.', [entry('patient', 'question', 'Evenings?')], 2), { status: 201 });
    }),
  );
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Ask a question' }));
  const send = screen.getByRole('button', { name: 'Send question' });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Your question'), { target: { value: 'Evenings?' } });
  fireEvent.click(send);
  expect(await screen.findByText('You asked a question.')).toBeInTheDocument();
  expect(sent).toEqual({ version: 1, choice: 'question', note: 'Evenings?' });
});

test('a refusal is shown and the buttons work again', async () => {
  serve([make('1', 'proposed', 'Physiotherapy.')]);
  server.use(http.post(`${base}/my/treatments/1/answers`, () => HttpResponse.json({ code: 'step_refused', message: 'This step is not allowed from where it is now.' }, { status: 409 })));
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This step is not allowed');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled());
});

test('a started treatment can no longer be answered', async () => {
  serve([make('1', 'started', 'Physiotherapy.', [entry('patient', 'accepted')])]);
  show();
  expect(await screen.findByText(/can no longer be changed/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Ask a question' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Decline' })).toBeNull();
});

test('a doctor reply is shown and a failed load is not an empty page', async () => {
  serve([make('1', 'question', 'Physiotherapy.', [entry('patient', 'question', 'Evenings?'), entry('doctor', null, 'Yes, evenings work.')])]);
  const { unmount } = show();
  expect(await screen.findByText('Your doctor replied: Yes, evenings work.')).toBeInTheDocument();
  unmount();
  server.use(http.get(`${base}/my/treatments`, () => HttpResponse.json({}, { status: 500 })));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent("couldn't load");
});

test('a doctor reply stays visible after a later patient answer', async () => {
  serve([make('1', 'accepted', 'Physiotherapy.', [entry('patient', 'question', 'Evenings?'), entry('doctor', null, 'Yes, evenings work.'), entry('patient', 'accepted')])]);
  show();
  expect(await screen.findByText('Your doctor replied: Yes, evenings work.')).toBeInTheDocument();
  expect(screen.getByText('You accepted this.')).toBeInTheDocument();
});

test('waiting treatments come first', () => {
  const settled = make('1', 'accepted', 'a', [entry('patient', 'accepted')]);
  const waiting = make('2', 'proposed', 'b');
  expect(needsAnswer(waiting)).toBe(true);
  expect(sortWaitingFirst([settled, waiting]).map((d) => d.id)).toEqual(['2', '1']);
  expect(yourAnswer(waiting)).toBe('You have not answered yet.');
});
