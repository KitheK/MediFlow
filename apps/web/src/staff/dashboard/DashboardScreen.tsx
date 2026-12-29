import { Heading, EmptyState } from 'ui/data';
import { Icon } from 'ui/icons';
import { days, percent, when } from './figures';
import { Figure, Guarded, useLoad } from './Report';
import { TrendChart } from './TrendChart';
import type { Client } from './useReports';
import './figures.css';

type Props = { client: Client; hospitalId: string | null };

export function DashboardScreen({ client, hospitalId }: Props) {
  const query = hospitalId ? { hospital_id: hospitalId } : {};
  const [figures, retryFigures] = useLoad(async () => (await client.GET('/reports/dashboard', { params: { query } })).data, `${hospitalId}`);
  const [trend, retryTrend] = useLoad(async () => (await client.GET('/reports/trends', { params: { query: { ...query, days: 7 } } })).data, `${hospitalId}`);

  return (
    <div className="figures-page">
      <Heading level={1}>Dashboard</Heading>
      <Guarded load={figures} what="hospital figures" retry={retryFigures}>
        {(report) =>
          report.total_patients === 0 && report.admitted_patients === 0 ? (
            <EmptyState icon="patients" title="No patients yet" level={2}>
              Figures appear here once patients are registered and admitted.
            </EmptyState>
          ) : (
            <section aria-labelledby="figures-title" className="figures-card">
              <Heading level={2} id="figures-title">Today's figures</Heading>
              <p>Worked out {when(report.worked_out_at)}.</p>
              <dl className="figures-grid">
                <Figure label="Patients registered" value={String(report.total_patients)} />
                <Figure label="Patients in a bed now" value={String(report.admitted_patients)} />
                <Figure label="Beds in use" value={percent(report.occupancy_rate)} />
                <Figure label="Average stay" value={days(report.average_length_of_stay_days)} />
                <Figure label="Readmissions" value={percent(report.readmission_rate)} />
              </dl>
            </section>
          )
        }
      </Guarded>
      <Guarded load={trend} what="the 7 day trend" retry={retryTrend}>
        {(report) =>
          report.points.length === 0 ? (
            <EmptyState icon="beds" title="No days to show" level={2}>The last 7 days have no bed figures yet.</EmptyState>
          ) : (
            <TrendChart
              title="Beds in use, last 7 days"
              unit="%"
              rows={report.points}
              series={[{ key: 'occupancy', label: 'Beds in use', dash: '', shape: 'circle' }]}
              tableCaption="Beds in use each day"
            />
          )
        }
      </Guarded>
      <section className="figures-card" aria-labelledby="waiting-title">
        <Heading level={2} id="waiting-title">
          <Icon name="waiting" /> Waiting list
        </Heading>
        <p>The waiting list is not built yet. Who is waiting will show here when it is.</p>
      </section>
    </div>
  );
}
