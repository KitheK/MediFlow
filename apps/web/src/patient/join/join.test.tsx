import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import api from '../../app/http';
import JoinPage from './index';

const REFUSED = "That code and date of birth don't match. Check the card, or ask the ward or reception for a new one.";
const seen: { url?: string; body?: string; address?: string }[] = [];
type Answer = { status: number; data?: unknown };
let answer: (body: { code: string; birth_date: string }) => Answer;
let save: () => Answer | 'offline';
const START = {
  passkey_token: 'opaque',
  expires_at: '2026-12-29T10:00:00Z',
  challenge: 'AQID-_8',
  user_handle: 'BAUG',
  passkey_site: 'clinic.example',
};
const MADE = {
  id: 'credential',
  getClientExtensionResults: () => ({ credProps: { rk: true } }),
  response: {
    clientDataJSON: new Uint8Array([251, 255, 1]).buffer,
    attestationObject: new Uint8Array([7, 8, 9]).buffer,
    getTransports: () => ['internal'],
  },
};
const create = vi.fn();

beforeEach(() => {
  seen.length = 0;
  create.mockReset().mockResolvedValue(MADE);
  Object.defineProperty(navigator, 'credentials', { value: { create }, configurable: true });
  answer = ({ code, birth_date }) =>
    code === 'K7M2Q9XA' && birth_date === '1980-03-09'
      ? { status: 200, data: START }
      : { status: 403, data: { code: 'code_refused' } };
  save = () => ({ status: 204 });
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    seen.push({ url: config.url, body: config.data, address: window.location.href });
    const result = config.url === '/api/passkeys' ? save() : answer(JSON.parse(config.data));
    if (result === 'offline') throw new AxiosError('offline', undefined, config);
    const { status, data } = result;
    const response = { status, data, statusText: '', headers: new AxiosHeaders(), config };
    if (status < 400) return response;
    throw new AxiosError('failed', undefined, config, null, response);
  };
});

function open(hash = '') {
  window.history.pushState({}, '', `/patient/join${hash}`);
  return render(<MemoryRouter><JoinPage /></MemoryRouter>);
}

async function fill(code: string | null, day: string, month: string, year: string) {
  if (code !== null) await userEvent.type(screen.getByLabelText('Your code'), code);
  await userEvent.type(screen.getByLabelText('Day'), day);
  await userEvent.type(screen.getByLabelText('Month'), month);
  await userEvent.type(screen.getByLabelText('Year'), year);
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

test('the code leaves the address bar as soon as the page opens', async () => {
  open('#K7M2Q9XA');

  await waitFor(() => expect(window.location.hash).toBe(''));
  expect(window.location.pathname).toBe('/patient/join');
  expect(screen.getByLabelText('Your code')).toHaveValue('K7M2Q9XA');
});

test('the code and the birth date are sent in the body, never in the address', async () => {
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  expect(await screen.findByRole('heading', { name: 'Your sign-in is ready' })).toBeInTheDocument();
  expect(seen[0].url).toBe('/api/sign-in-code/redeem');
  expect(JSON.parse(seen[0].body!)).toEqual({ code: 'K7M2Q9XA', birth_date: '1980-03-09' });
  expect(seen[0].address).not.toContain('K7M2Q9XA');
  expect(seen[0].address).not.toContain('1980');
});

test('a wrong code and a wrong date of birth give the same message', async () => {
  const wrongCode = open();
  await fill('ZZZZZZZZ', '9', '3', '1980');
  const first = (await screen.findByRole('alert')).textContent;
  wrongCode.unmount();

  open('#K7M2Q9XA');
  await fill(null, '10', '3', '1980');
  const second = (await screen.findByRole('alert')).textContent;

  expect(first).toBe(REFUSED);
  expect(second).toBe(REFUSED);
  expect(create).not.toHaveBeenCalled();
});

test('a date that is not a real day gets the same message and sends nothing', async () => {
  open('#K7M2Q9XA');
  await fill(null, '31', '2', '1980');

  expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED);
  expect(seen).toHaveLength(0);
});

test('a locked or expired code gets the same message as a wrong one', async () => {
  answer = () => ({ status: 403, data: { code: 'code_refused' } });
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED);
});

test('too many tries asks the person to wait', async () => {
  answer = () => ({ status: 429, data: {} });
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  expect(await screen.findByRole('alert')).toHaveTextContent(/too many tries/i);
});

test('the passkey answers the challenge from the server and is sent to be saved', async () => {
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  await screen.findByRole('heading', { name: 'Your sign-in is ready' });
  expect(create).toHaveBeenCalledTimes(1);
  const { publicKey } = create.mock.calls[0][0];
  expect([...publicKey.challenge]).toEqual([1, 2, 3, 251, 255]);
  expect([...publicKey.user.id]).toEqual([4, 5, 6]);
  expect(publicKey.rp.id).toBe('clinic.example');
  expect(publicKey.pubKeyCredParams).toEqual([{ type: 'public-key', alg: -7 }]);
  expect(publicKey.authenticatorSelection).toEqual({ residentKey: 'required', userVerification: 'required' });
  expect(seen[1].url).toBe('/api/passkeys');
  expect(JSON.parse(seen[1].body!)).toEqual({
    passkey_token: 'opaque',
    client_data: '-_8B',
    attestation: 'BwgJ',
    transports: ['internal'],
    discoverable: true,
  });
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
});

test('a passkey the server refuses is never called ready, and the next try makes a new one', async () => {
  save = () => ({ status: 403, data: { code: 'passkey_refused' } });
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't save your passkey.*new card/i);
  expect(screen.queryByRole('heading', { name: 'Your sign-in is ready' })).not.toBeInTheDocument();
  save = () => ({ status: 204 });
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Your sign-in is ready' })).toBeInTheDocument();
  expect(create).toHaveBeenCalledTimes(2);
});

test('after a lost connection the same passkey is sent again', async () => {
  save = () => 'offline';
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't reach MediFlow/i);
  save = () => ({ status: 204 });
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Your sign-in is ready' })).toBeInTheDocument();
  expect(create).toHaveBeenCalledTimes(1);
});

test('a passkey that could not be made says so and lets the person try again', async () => {
  create.mockRejectedValueOnce(new Error('cancelled'));
  open('#K7M2Q9XA');
  await fill(null, '9', '3', '1980');

  expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't make your passkey/i);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Your sign-in is ready' })).toBeInTheDocument();
  expect(seen.map((request) => request.url)).toEqual(['/api/sign-in-code/redeem', '/api/passkeys']);
});

test('the page has no accessibility violations', async () => {
  const { container } = open();

  expect((await axe(container)).violations).toEqual([]);
});
