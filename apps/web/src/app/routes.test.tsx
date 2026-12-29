import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import App from './App';
import { fakeManager, startFakeServer } from './fakeServer';
import { NotBuilt } from './NotBuilt';

const router = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../router.json'), 'utf8'));
const folders = Object.values(router.parts as Record<string, { paths: string[] }>)
  .flatMap((part) => part.paths)
  .flatMap((path) => path.match(/^apps\/web\/src\/((?:staff|patient)\/[^/]+)\/\*\*$/)?.[1] ?? []);
const pages = folders.filter((folder) => folder !== 'patient/frame');
const aboutPatients = [
  'staff/patients', 'staff/admissions', 'staff/appointments', 'staff/decisions',
  'staff/scan', 'staff/invite', 'staff/matches',
];

async function open(address: string, role?: string) {
  startFakeServer({ role });
  window.history.pushState({}, '', role ? '/auth/callback?code=1' : address);
  render(<App manager={fakeManager({ state: address })} />);
  if (role) await screen.findByTestId('page').catch(() => undefined);
}

const signInButton = () => screen.findByRole('button', { name: 'Sign in' });

test('router.json names pages for staff and for patients', () => {
  expect(pages.some((page) => page.startsWith('staff/'))).toBe(true);
  expect(pages.some((page) => page.startsWith('patient/'))).toBe(true);
});

test.each(pages.filter((page) => page.startsWith('staff/')))('/%s and every address below it open the page in that folder', async (page) => {
  await open(`/${page}/something`, 'admin');

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', page);
  expect(window.location.pathname).toBe(`/${page}/something`);
});

test.each(pages.filter((page) => page.startsWith('patient/') && page !== 'patient/join'))('/%s opens for a patient', async (page) => {
  await open(`/${page}/something`, 'patient');

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', page);
});

test.each(pages.filter((page) => page !== 'patient/join'))('/%s asks a signed-out person to sign in', async (page) => {
  await open(`/${page}`);

  expect(await signInButton()).toBeInTheDocument();
});

test('a new patient can open the page that sets up their sign-in', async () => {
  await open('/patient/join');

  expect(await screen.findByTestId('page')).toBeInTheDocument();
  expect(window.location.pathname).toBe('/patient/join');
});

test.each(aboutPatients)('/%s is refused to a role that cannot open patients', async (page) => {
  await open(`/${page}`, 'manager');

  expect(await screen.findByText("Your role can't open this page")).toBeInTheDocument();
  expect(screen.queryByTestId('page')).not.toBeInTheDocument();
});

test.each([...aboutPatients, 'staff/dashboard', 'staff/clinic-code'])('a patient who opens /%s lands on their own home page', async (page) => {
  await open(`/${page}`, 'patient');

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', 'patient/home');
  expect(window.location.pathname).toBe('/patient/home');
});

test('a member of staff who opens a patient address lands on the staff dashboard', async () => {
  await open('/patient/record', 'nurse');

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', 'staff/dashboard');
});

test('a page that is not built says so', () => {
  render(<NotBuilt page="Beds and equipment" />);

  expect(screen.getByRole('heading', { name: 'Beds and equipment' })).toBeInTheDocument();
  expect(screen.getByText("This page isn't built yet.")).toBeInTheDocument();
});

test('an unknown address in the staff area leads to the dashboard', async () => {
  await open('/nowhere', 'nurse');

  expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/staff/dashboard');
});
