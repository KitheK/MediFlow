import { useMemo } from 'react';
import { useAuth } from '../../app/AuthContext';
import { usePatientClient } from '../record/client';
import { createClock } from './clock';
import { PassScreen } from './PassScreen';
import { watchSignOut } from './watch';

watchSignOut();

export default function PassPage() {
  const { user } = useAuth();
  const clock = useMemo(createClock, []);
  return <PassScreen client={usePatientClient()} clock={clock} owner={user?.id ?? ''} />;
}
