import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { fakeManager, startFakeServer } from './fakeServer';
import { menuFor } from './menu';

async function openAs(role: string, address: string) {
  startFakeServer({ role });
  window.history.pushState({}, '', '/auth/callback?code=1');
  render(<App manager={fakeManager({ state: address })} />);
  return screen.findByRole('navigation', { name: 'Main menu' });
}

const names = (role: string) => menuFor(role).flatMap((group) => group.items.map((item) => item.name));

test('the groups are Care, Hospital and Insight', () => {
  expect(menuFor('admin').map((group) => group.name)).toEqual(['Care', 'Hospital', 'Insight']);
});

test('a role that cannot open patients does not see the pages about patients', () => {
  expect(names('manager')).not.toContain('Patients');
  expect(names('manager')).not.toContain('Appointments');
  expect(names('nurse')).toEqual(expect.arrayContaining(['Patients', 'Appointments']));
});

test.each(['admin', 'doctor', 'nurse', 'manager', 'analyst'])('%s never sees Care decisions', (role) => {
  expect(names(role)).not.toContain('Care decisions');
});

test('the menu on screen shows only what the role can use', async () => {
  const menu = await openAs('manager', '/staff/dashboard');

  expect(within(menu).getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
  expect(within(menu).queryByRole('link', { name: 'Patients' })).not.toBeInTheDocument();
  expect(within(menu).queryByRole('link', { name: /care decisions/i })).not.toBeInTheDocument();
});

test('the current page is marked', async () => {
  const menu = await openAs('nurse', '/staff/patients/123');

  expect(within(menu).getByRole('link', { name: 'Patients' })).toHaveAttribute('aria-current', 'page');
  expect(within(menu).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
});

test('the phone menu opens and closes with its button and Escape', async () => {
  const menu = await openAs('nurse', '/staff/dashboard');
  const button = screen.getByRole('button', { name: 'Menu' });

  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(menu).toHaveAttribute('data-open', 'false');
  await userEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(menu).toHaveAttribute('data-open', 'true');
  await userEvent.keyboard('{Escape}');
  expect(menu).toHaveAttribute('data-open', 'false');
});

test('choosing a page closes the phone menu', async () => {
  const menu = await openAs('nurse', '/staff/dashboard');

  await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
  await userEvent.click(within(menu).getByRole('link', { name: 'Patients' }));

  expect(await screen.findByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
  expect(window.location.pathname).toBe('/staff/patients');
});

test.each([
  ['/dashboard', '/staff/dashboard'],
  ['/patients', '/staff/patients'],
  ['/appointments', '/staff/appointments'],
  ['/doctors', '/staff/people'],
  ['/analytics', '/staff/analytics'],
  ['/resources', '/staff/beds'],
  ['/settings', '/staff/settings'],
])('the old address %s leads to %s', async (old, current) => {
  await openAs('admin', old);

  const page = await screen.findByTestId('page');
  expect(page).toHaveAttribute('data-folder', current.slice(1));
  expect(window.location.pathname).toBe(current);
});

test('a patient who opens an old address ends on their home page', async () => {
  startFakeServer({ role: 'patient' });
  window.history.pushState({}, '', '/auth/callback?code=1');
  render(<App manager={fakeManager({ state: '/patients' })} />);

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', 'patient/home');
});

test('signing out is a button in the menu', async () => {
  const menu = await openAs('nurse', '/staff/dashboard');

  expect(within(menu).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  expect(within(menu).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/staff/settings');
});

test('choosing the page already open closes the phone menu', async () => {
  const menu = await openAs('nurse', '/staff/dashboard');

  await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
  await userEvent.click(within(menu).getByRole('link', { name: 'Dashboard' }));

  expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
});
