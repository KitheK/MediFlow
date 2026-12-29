import { useReportClient, useHospitalId } from '../dashboard/useReports';
import { DashboardScreen } from './DashboardScreen';

export default function DashboardPage() {
  const client = useReportClient();
  const hospitalId = useHospitalId();
  if (hospitalId === undefined) return <p role="status">Loading…</p>;
  return <DashboardScreen client={client} hospitalId={hospitalId} />;
}
