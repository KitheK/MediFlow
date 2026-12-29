import axios from 'axios';
import { useAuth } from '../../app/AuthContext';
import { authApi } from '../../app/http';
import { SettingsScreen } from './SettingsScreen';

const changePassword = async (current: string, next: string) => {
  try {
    await authApi.changePassword(current, next);
  } catch (error) {
    const detail = axios.isAxiosError(error) ? error.response?.data?.detail : undefined;
    throw new Error(typeof detail === 'string' ? detail : 'The password could not be changed.');
  }
};

export default function SettingsPage() {
  const { user } = useAuth();
  if (!user) return <p role="status">Loading your account.</p>;
  return <SettingsScreen person={user} changePassword={changePassword} />;
}
