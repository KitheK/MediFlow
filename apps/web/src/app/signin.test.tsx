import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { TOKEN, fakeManager, startFakeServer } from './fakeServer';
import { createManager } from './oidc';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  startFakeServer();
});

function visit(address: string, manager = fakeManager()) {
  window.history.pushState({}, '', address);
  render(<App manager={manager} />);
  return manager;
}

test('the sign-in page says that every patient is made up', async () => {
  visit('/login');

  expect(await screen.findByRole('heading', { name: 'Sign in to MediFlow' })).toBeInTheDocument();
  expect(screen.getByText(/every patient in MediFlow is made up/i)).toBeInTheDocument();
  expect(screen.getByText(/only if you have just seen it on your own screen/i)).toBeInTheDocument();
});

test('the sign-in button goes to Keycloak and remembers where the person was going', async () => {
  const manager = visit('/staff/patients');

  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));

  expect(manager.signinRedirect).toHaveBeenCalledWith({ state: '/staff/patients' });
});

test('coming back from Keycloak opens the page the person wanted', async () => {
  visit('/auth/callback?code=1', fakeManager({ state: '/staff/patients' }));

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', 'staff/patients');
});

test.each(['https://evil.example/', '//evil.example'])('a return address of %s is ignored', async (state) => {
  visit('/auth/callback?code=1', fakeManager({ state }));

  expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/staff/dashboard');
});

test('a sign-in that fails says so and offers another try', async () => {
  visit('/auth/callback?code=1', fakeManager({ fails: true }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in did not finish.');
  expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/login');
});

test('the sign-in token is never kept in browser storage', async () => {
  visit('/auth/callback?code=1');
  await screen.findByRole('navigation', { name: 'Main menu' });

  const stored = JSON.stringify({ ...localStorage, ...sessionStorage });

  expect(stored).not.toContain(TOKEN);
  expect(localStorage.length + sessionStorage.length).toBe(0);
});

test('the Keycloak settings keep the signed-in person in memory only', async () => {
  const manager = createManager();
  const { User } = await import('oidc-client-ts');

  await manager.storeUser(new User({ access_token: 'secret-token', token_type: 'Bearer', profile: {} as never }));

  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret-token');
});

test('signing out forgets the person and ends the Keycloak session', async () => {
  const manager = visit('/auth/callback?code=1');
  await screen.findByRole('navigation', { name: 'Main menu' });

  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

  expect(manager.removeUser).toHaveBeenCalled();
  expect(manager.signoutRedirect).toHaveBeenCalled();
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
});

test('the page that main.tsx puts on screen is the sign-in page', async () => {
  window.history.pushState({}, '', '/');
  document.body.innerHTML = '<div id="root"></div>';

  await act(async () => { await import('./main'); });

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  document.body.innerHTML = '';
});
