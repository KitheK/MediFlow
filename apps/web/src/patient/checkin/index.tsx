import { usePatientClient } from '../record/client';
import { CheckInScreen } from './CheckInScreen';

export default function CheckInPage() {
  return <CheckInScreen client={usePatientClient()} />;
}
