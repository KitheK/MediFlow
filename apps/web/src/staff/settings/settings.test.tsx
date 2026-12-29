import { render, screen } from '@testing-library/react';
import SettingsPage from './index';
import { SettingsScreen } from './SettingsScreen';

const person = { first_name: 'Ada', last_name: 'Test', username: 'ada.test', email: 'ada@example.test', role: 'nurse' };
const user = { id: '1', ...person };

let signedIn: typeof user | null = user;
vi.mock('../../app/AuthContext', () => ({ useAuth: () => ({ user: signedIn }) }));

test('shows the account details as read-only text and invents nothing else', () => {
  render(<SettingsScreen person={person} />);
  expect(screen.getByText('Ada Test')).toBeInTheDocument();
  expect(screen.getByText('ada.test')).toBeInTheDocument();
  expect(screen.getByText('ada@example.test')).toBeInTheDocument();
  expect(screen.getByText('nurse')).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByText(/password|notification|backup|uptime|cpu|database/i)).toBeNull();
});

test('empty details are left out', () => {
  render(<SettingsScreen person={{ ...person, email: '' }} />);
  expect(screen.queryByText('Email')).toBeNull();
});

test('the page shows the signed-in person', () => {
  signedIn = user;
  render(<SettingsPage />);
  expect(screen.getByText('ada@example.test')).toBeInTheDocument();
});

test('the page waits while the person is not loaded', () => {
  signedIn = null;
  render(<SettingsPage />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading your account.');
});
