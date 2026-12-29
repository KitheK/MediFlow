import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import SettingsPage from './index';
import { authApi } from '../../app/http';

const user = { id: '1', username: 'ada.test', email: 'ada@example.test', first_name: 'Ada', last_name: 'Test', role: 'nurse' };

vi.mock('../../app/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../app/http', async (original) => {
  const real = await original<typeof import('../../app/http')>();
  return { ...real, authApi: { changePassword: vi.fn() } };
});

const submit = async () => {
  const typist = userEvent.setup();
  await typist.type(screen.getByLabelText('Current password'), 'old-pass');
  await typist.type(screen.getByLabelText('New password'), 'longenough');
  await typist.type(screen.getByLabelText('Confirm new password'), 'longenough');
  await typist.click(screen.getByRole('button', { name: 'Change password' }));
};

test('the page sends the passwords through the password call', async () => {
  vi.mocked(authApi.changePassword).mockResolvedValue({});
  render(<SettingsPage />);
  await submit();
  expect(authApi.changePassword).toHaveBeenCalledWith('old-pass', 'longenough');
  expect(await screen.findByRole('status')).toHaveTextContent('Password changed.');
});

test('the server reason is shown when it refuses', async () => {
  const refusal = new AxiosError('bad', '400', undefined, undefined, { status: 400, data: { detail: 'Current password is incorrect' } } as never);
  vi.mocked(authApi.changePassword).mockRejectedValue(refusal);
  render(<SettingsPage />);
  await submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect');
});
