import { usePatientClient } from '../record/client';
import { DetailsScreen } from './DetailsScreen';

export default function DetailsPage() {
  return <DetailsScreen client={usePatientClient()} />;
}
