import { usePatientClient } from './client';
import { RecordScreen } from './RecordScreen';

export default function RecordPage() {
  return <RecordScreen client={usePatientClient()} />;
}
