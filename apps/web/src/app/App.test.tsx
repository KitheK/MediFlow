import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { PASSWORD, REFUSED, USERNAME, startFakeServer, stopFakeServer } from './fakeServer';

beforeEach(() => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  startFakeServer();
});

async function signIn(password = PASSWORD) {
  await userEvent.type(await screen.findByLabelText('Username'), USERNAME);
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

const menu = () => within(screen.getByRole('navigation', { name: 'Main menu' }));

test('the page that main.tsx puts on screen is the sign-in form', async () => {
  document.body.innerHTML = '<div id="root"></div>';

  await act(async () => { await import('./main'); });

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  document.body.innerHTML = '';
});

test('signing in opens the dashboard with figures from the server', async () => {
  render(<App />);

  await signIn();

  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  expect(screen.getByText('62.5%')).toBeInTheDocument();
});

test('a wrong password is explained and leaves you on the sign-in form', async () => {
  render(<App />);

  await signIn('not-the-password');

  expect(await screen.findByText(REFUSED)).toBeInTheDocument();
  expect(screen.getByLabelText('Username')).toHaveValue(USERNAME);
});

test('signing in while the server is down says so', async () => {
  stopFakeServer();
  render(<App />);

  await signIn();

  expect(await screen.findByText(/check that the MediFlow server is running/i)).toBeInTheDocument();
});

test('the dashboard says when its figures could not be loaded', async () => {
  startFakeServer({ failing: ['/api/analytics/dashboard'] });
  render(<App />);

  await signIn();

  expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent(/could not load/i);
  expect(screen.queryByText('0%')).not.toBeInTheDocument();
});

test('an expired session returns you to the sign-in form', async () => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });
  localStorage.setItem('token', 'expired');

  await userEvent.click(menu().getByRole('link', { name: 'Patients' }));

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
});

test('you stay signed in when the page is reopened', async () => {
  const { unmount } = render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });
  unmount();

  render(<App />);

  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
});

test('someone who is not signed in is sent to the sign-in form', async () => {
  window.history.pushState({}, '', '/patients');

  render(<App />);

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  expect(screen.queryByText('Alice Johnson')).not.toBeInTheDocument();
});

test.each([
  ['Patients', 'Patients'],
  ['Appointments', 'Appointment Management'],
  ['Doctors', 'Medical Staff Management'],
  ['Analytics', 'Analytics'],
  ['Resources', 'Resources'],
  ['Settings', 'Settings'],
])('the menu opens %s', async (link, heading) => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  await userEvent.click(menu().getByRole('link', { name: link }));

  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
});

test('the patient list shows patients from the server', async () => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  await userEvent.click(menu().getByRole('link', { name: 'Patients' }));

  expect(await screen.findByText('Alice Johnson')).toBeInTheDocument();
});

test.each(['Appointments', 'Doctors'])('%s says its rows are only samples', async (link) => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  await userEvent.click(menu().getByRole('link', { name: link }));

  expect(await screen.findByRole('note')).toHaveTextContent(/sample data/i);
});

test('logging out returns to the sign-in form', async () => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  await userEvent.click(screen.getByTitle('Logout'));

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  await waitFor(() => expect(localStorage.getItem('token')).toBeNull());
});

async function signInAs(role: string) {
  startFakeServer({ role });
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });
}

test('a manager is not offered the patients page', async () => {
  await signInAs('manager');

  expect(menu().queryByRole('link', { name: 'Patients' })).not.toBeInTheDocument();
  expect(menu().getByRole('link', { name: 'Resources' })).toBeInTheDocument();
});

test('a manager who opens the patients address is told their role cannot', async () => {
  window.history.pushState({}, '', '/patients');
  localStorage.setItem('token', 'token-for-kim');
  startFakeServer({ role: 'manager' });

  render(<App />);

  expect(await screen.findByText("Your role can't open this page")).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Patients' })).not.toBeInTheDocument();
});

test('a nurse sees the dashboard without a profit margin', async () => {
  await signInAs('nurse');

  expect(screen.getByText('62.5%')).toBeInTheDocument();
  expect(screen.queryByText('Profit Margin')).not.toBeInTheDocument();
});

test('a nurse sees analytics without finances', async () => {
  await signInAs('nurse');

  await userEvent.click(menu().getByRole('link', { name: 'Analytics' }));

  expect(await screen.findByRole('heading', { name: 'Analytics' })).toBeInTheDocument();
  expect(screen.queryByText('Profit Margin')).not.toBeInTheDocument();
  expect(screen.queryByText('Cost Analysis')).not.toBeInTheDocument();
});

test('an analyst still sees finances', async () => {
  await signInAs('analyst');
  expect(screen.getByText('Profit Margin')).toBeInTheDocument();

  await userEvent.click(menu().getByRole('link', { name: 'Analytics' }));

  expect(await screen.findByText('Cost Analysis')).toBeInTheDocument();
});

test.each([['nurse', 0], ['admin', 1]])('%s sees %i delete buttons on the patient list', async (role, buttons) => {
  await signInAs(role);

  await userEvent.click(menu().getByRole('link', { name: 'Patients' }));

  expect(await screen.findByText('Alice Johnson')).toBeInTheDocument();
  expect(screen.queryAllByTitle('Delete')).toHaveLength(buttons);
});

test('the next person to sign in never sees figures loaded for the last one', async () => {
  await signInAs('nurse');
  await userEvent.click(screen.getByTitle('Logout'));
  await screen.findByRole('button', { name: 'Sign in' });
  startFakeServer({ role: 'manager', hanging: ['/api/analytics/dashboard'] });

  await signIn();

  expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
  expect(screen.queryByText('62.5%')).not.toBeInTheDocument();
  expect(screen.queryByText('Profit Margin')).not.toBeInTheDocument();
});
