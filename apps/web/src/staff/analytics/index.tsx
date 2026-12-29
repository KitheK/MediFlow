import { useReportClient, useHospitalId } from '../dashboard/useReports';
import { AnalyticsScreen } from './AnalyticsScreen';

export default function AnalyticsPage() {
  const client = useReportClient();
  const hospitalId = useHospitalId();
  if (hospitalId === undefined) return <p role="status">Loading…</p>;
  return <AnalyticsScreen client={client} hospitalId={hospitalId} />;
}
