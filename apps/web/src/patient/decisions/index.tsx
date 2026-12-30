import { usePatientClient } from '../record/client';
import { DecisionsScreen } from './DecisionsScreen';

export default function DecisionsPage() {
  return <DecisionsScreen client={usePatientClient()} />;
}
