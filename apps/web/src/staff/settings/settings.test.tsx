import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { authApi } from '../../app/http';
import SettingsPage from './index';
import { SettingsScreen } from './SettingsScreen';

const person = { first_name: 'Ada', last_name: 'Test', username: 'ada.test', email: 'ada@example.test', role: 'nurse' };
const user = { id: '1', ...person };

let signedIn: typeof user | null = user;
vi.mock('../../app/http', () => ({ authApi: { changePassword: vi.fn() } }));
vi.mock('../../app/AuthContext', () => ({ useAuth: () => ({ user: signedIn }) }));

test('shows the account details as read-only text, one password form and invents nothing else', () => {
  render(<SettingsScreen person={person} />);
  expect(screen.getByText('Ada Test')).toBeInTheDocument();
  expect(screen.getByText('ada.test')).toBeInTheDocument();
  expect(screen.getByText('ada@example.test')).toBeInTheDocument();
  expect(screen.getByText('nurse')).toBeInTheDocument();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByText(/notification|backup|uptime|cpu|database/i)).toBeNull();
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

async function fill(current: string, next: string, confirm: string) {
  const user = userEvent.setup();
  render(<SettingsScreen person={person} />);
  await user.type(screen.getByLabelText('Current password'), current);
  await user.type(screen.getByLabelText('New password'), next);
  await user.type(screen.getByLabelText('Confirm new password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Change password' }));
}

beforeEach(() => vi.mocked(authApi.changePassword).mockReset());

test('a good password change calls the server and clears the fields', async () => {
  vi.mocked(authApi.changePassword).mockResolvedValue({});
  await fill('old-secret', 'new-secret-1', 'new-secret-1');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Password changed.'));
  expect(authApi.changePassword).toHaveBeenCalledWith('old-secret', 'new-secret-1');
  expect(screen.getByLabelText('Current password')).toHaveValue('');
});

test('a refusal shows the server detail and keeps what was typed', async () => {
  vi.mocked(authApi.changePassword).mockImplementationOnce(async () => { throw Object.assign(new Error('refused'), { response: { data: { detail: 'Current password is wrong' } } }); });
  await fill('old-secret', 'new-secret-1', 'new-secret-1');
  expect(await screen.findByRole('alert')).toHaveTextContent('Current password is wrong');
  expect(screen.getByLabelText('New password')).toHaveValue('new-secret-1');
});

test('a mismatch or a short password sends nothing', async () => {
  await fill('old-secret', 'new-secret-1', 'other-secret');
  expect(await screen.findByRole('alert')).toHaveTextContent('do not match');
  expect(authApi.changePassword).not.toHaveBeenCalled();
});

test('a short new password sends nothing', async () => {
  await fill('old-secret', 'short', 'short');
  expect(await screen.findByRole('alert')).toHaveTextContent('at least 8');
  expect(authApi.changePassword).not.toHaveBeenCalled();
});
