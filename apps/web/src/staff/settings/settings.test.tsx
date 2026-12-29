import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsScreen, passwordProblem } from './SettingsScreen';

const person = { first_name: 'Ada', last_name: 'Test', username: 'ada.test', email: 'ada@example.test', role: 'nurse' };

const show = (change = vi.fn().mockResolvedValue(undefined)) => {
  render(<SettingsScreen person={person} changePassword={change} />);
  return change;
};

const fill = async (current: string, next: string, again: string) => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Current password'), current);
  await user.type(screen.getByLabelText('New password'), next);
  await user.type(screen.getByLabelText('Confirm new password'), again);
  await user.click(screen.getByRole('button', { name: 'Change password' }));
};

test('shows the account details as read-only text and invents nothing else', () => {
  show();
  expect(screen.getByText('ada.test')).toBeInTheDocument();
  expect(screen.getByText('ada@example.test')).toBeInTheDocument();
  expect(screen.getByText('nurse')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  expect(screen.queryByText(/notification|backup|uptime|cpu|database/i)).toBeNull();
});

test('passwordProblem names the first problem', () => {
  expect(passwordProblem('a', 'short', 'short')).toBe('The new password must be at least 8 characters.');
  expect(passwordProblem('a', 'longenough', 'different')).toBe('The two new passwords do not match.');
  expect(passwordProblem('a', 'longenough', 'longenough')).toBeNull();
});

test('a mismatch is explained and nothing is sent', async () => {
  const change = show();
  await fill('old-pass', 'longenough', 'longenougX');
  expect(await screen.findByRole('alert')).toHaveTextContent('The two new passwords do not match.');
  expect(change).not.toHaveBeenCalled();
});

test('changing the password sends both passwords and clears the form', async () => {
  const change = show();
  await fill('old-pass', 'longenough', 'longenough');
  expect(change).toHaveBeenCalledWith('old-pass', 'longenough');
  expect(await screen.findByRole('status')).toHaveTextContent('Password changed.');
  expect(screen.getByLabelText('Current password')).toHaveValue('');
  expect(screen.getByLabelText('New password')).toHaveValue('');
});

test('a refusal from the server is shown and the form keeps what was typed', async () => {
  show(vi.fn().mockRejectedValue(new Error('Current password is incorrect')));
  await fill('wrong', 'longenough', 'longenough');
  expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect');
  expect(screen.getByLabelText('New password')).toHaveValue('longenough');
});

test('the password fields can be shown and hidden', async () => {
  show();
  const user = userEvent.setup();
  expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'password');
  await user.click(screen.getByRole('checkbox', { name: 'Show passwords' }));
  expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
});
