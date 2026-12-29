import { useAuth } from '../../app/AuthContext';
import { SettingsScreen } from './SettingsScreen';

export default function SettingsPage() {
  const { user } = useAuth();
  if (!user) return <p role="status">Loading your account.</p>;
  return <SettingsScreen person={user} />;
}
