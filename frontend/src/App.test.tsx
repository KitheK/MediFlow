import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { PASSWORD, USERNAME, startFakeServer, stopFakeServer } from './fakeServer';

beforeEach(() => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  startFakeServer();
});

async function signIn(password = PASSWORD) {
  userEvent.type(await screen.findByLabelText('Username'), USERNAME);
  userEvent.type(screen.getByLabelText('Password'), password);
  userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

const menu = () => within(screen.getByRole('navigation', { name: 'Main menu' }));

test('the page that index.tsx puts on screen is the sign-in form', async () => {
  document.body.innerHTML = '<div id="root"></div>';

  await act(async () => { require('./index'); });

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

  expect(await screen.findByText('Incorrect username or password')).toBeInTheDocument();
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

  userEvent.click(menu().getByRole('link', { name: 'Patients' }));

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

  userEvent.click(menu().getByRole('link', { name: link }));

  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
});

test('the patient list shows patients from the server', async () => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  userEvent.click(menu().getByRole('link', { name: 'Patients' }));

  expect(await screen.findByText('Alice Johnson')).toBeInTheDocument();
});

test.each(['Appointments', 'Doctors'])('%s says its rows are only samples', async (link) => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  userEvent.click(menu().getByRole('link', { name: link }));

  expect(await screen.findByRole('note')).toHaveTextContent(/sample data/i);
});

test('logging out returns to the sign-in form', async () => {
  render(<App />);
  await signIn();
  await screen.findByRole('heading', { name: 'Dashboard' });

  userEvent.click(screen.getByTitle('Logout'));

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  await waitFor(() => expect(localStorage.getItem('token')).toBeNull());
});
