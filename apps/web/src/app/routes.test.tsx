import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import App from './App';
import { startFakeServer } from './fakeServer';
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

function open(address: string, role?: string) {
  localStorage.clear();
  if (role) localStorage.setItem('token', 'token-for-kim');
  startFakeServer({ role });
  window.history.pushState({}, '', address);
  render(<App />);
}

const signInButton = () => screen.findByRole('button', { name: 'Sign in' });

test('router.json names pages for staff and for patients', () => {
  expect(pages.some((page) => page.startsWith('staff/'))).toBe(true);
  expect(pages.some((page) => page.startsWith('patient/'))).toBe(true);
});

test.each(pages)('/%s and every address below it open the page in that folder', async (page) => {
  open(`/${page}/something`, 'admin');

  expect(await screen.findByTestId('page')).toHaveAttribute('data-folder', page);
  expect(window.location.pathname).toBe(`/${page}/something`);
});

test.each(pages.filter((page) => page !== 'patient/join'))('/%s asks a signed-out person to sign in', async (page) => {
  open(`/${page}`);

  expect(await signInButton()).toBeInTheDocument();
});

test('a new patient can open the page that sets up their sign-in', async () => {
  open('/patient/join');

  expect(await screen.findByTestId('page')).toBeInTheDocument();
  expect(window.location.pathname).toBe('/patient/join');
});

test.each(aboutPatients)('/%s is refused to a role that cannot open patients', async (page) => {
  open(`/${page}`, 'manager');

  expect(await screen.findByText("Your role can't open this page")).toBeInTheDocument();
  expect(screen.queryByTestId('page')).not.toBeInTheDocument();
});

test('a page that is not built says so', () => {
  render(<NotBuilt page="Beds and equipment" />);

  expect(screen.getByRole('heading', { name: 'Beds and equipment' })).toBeInTheDocument();
  expect(screen.getByText("This page isn't built yet.")).toBeInTheDocument();
});
