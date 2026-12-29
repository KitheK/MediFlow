import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { DataTable, EmptyState, Heading } from 'ui/data';
import { SelectField } from 'ui/forms';
import { allPages } from '../admissions/paging';
import { days, percent, when } from '../dashboard/figures';
import { Guarded, useLoad } from '../dashboard/Report';
import { TrendChart } from '../dashboard/TrendChart';
import type { Client } from '../dashboard/useReports';
import '../dashboard/figures.css';

type Props = { client: Client; hospitalId: string | null };
type DepartmentReport = { department_id: string; occupancy_rate: number; average_length_of_stay_days: number; readmission_rate: number; worked_out_at: string };
type Department = { id: string; name: string };

const periods = [7, 30, 90];

export function AnalyticsScreen({ client, hospitalId }: Props) {
  const [period, setPeriod] = useState(30);
  const query = hospitalId ? { hospital_id: hospitalId } : {};
  const [trend, retryTrend] = useLoad(async () => (await client.GET('/reports/trends', { params: { query: { ...query, days: period } } })).data, `${hospitalId}:${period}`);
  const [departments, retryDepartments] = useLoad(async () => {
    const reports = await allPages<DepartmentReport>(async (after) => (await client.GET('/reports/departments', { params: { query: { ...query, after } } })).data as never);
    if (!reports) return undefined;
    const names = hospitalId
      ? await allPages<Department>(async (after) => (await client.GET('/hospitals/{hospital_id}/departments', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never)
      : [];
    if (!names) return undefined;
    const nameOf = new Map(names.map((d) => [d.id, d.name]));
    return reports.map((r) => ({ ...r, name: nameOf.get(r.department_id) ?? 'Unnamed department' }));
  }, `${hospitalId}`);

  return (
    <div className="figures-page">
      <Heading level={1}>Analytics</Heading>
      <SelectField
        label="Period"
        value={String(period)}
        onChange={(event) => setPeriod(Number(event.target.value))}
        options={periods.map((p) => ({ value: String(p), label: `Last ${p} days` }))}
      />
      <Guarded load={trend} what="the trends" retry={retryTrend}>
        {(report) =>
          report.points.length === 0 ? (
            <EmptyState icon="beds" title="No days to show" level={2}>There are no bed figures for the last {period} days.</EmptyState>
          ) : (
            <>
              <p>Worked out {when(report.worked_out_at)}.</p>
              <TrendChart
                title="Beds in use"
                unit="%"
                rows={report.points}
                series={[{ key: 'occupancy', label: 'Beds in use', dash: '', shape: 'circle' }]}
                tableCaption="Beds in use each day"
              />
              <TrendChart
                title="Admissions and discharges"
                unit="patients"
                rows={report.points}
                series={[
                  { key: 'admissions', label: 'Admissions', dash: '', shape: 'circle' },
                  { key: 'discharges', label: 'Discharges', dash: '6 4', shape: 'square' },
                ]}
                tableCaption="Admissions and discharges each day"
              />
            </>
          )
        }
      </Guarded>
      <Guarded load={departments} what="the department figures" retry={retryDepartments}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState icon="departments" title="No departments yet" level={2}>Department figures appear once a department has beds.</EmptyState>
          ) : (
            <section className="figures-card" aria-labelledby="departments-title">
              <Heading level={2} id="departments-title">Departments</Heading>
              <div className="figures-chart" aria-hidden="true">
                <ResponsiveContainer width="100%" height={Math.max(160, rows.length * 44)}>
                  <BarChart data={rows.map((r) => ({ name: r.name, beds: Math.round(r.occupancy_rate * 1000) / 10 }))} layout="vertical" margin={{ right: 40 }}>
                    <CartesianGrid strokeDasharray="2 4" />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 14 }} />
                    <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 14 }} />
                    <Bar dataKey="beds" fill="#0b5f5c" isAnimationActive={false}>
                      <LabelList dataKey="beds" position="right" formatter={(v) => `${v}%`} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <DataTable
                caption="Figures for each department"
                rowHeader="department"
                rows={rows}
                rowKey={(r) => r.department_id}
                emptyTitle="No departments yet"
                columns={[
                  { key: 'department', header: 'Department', render: (r) => r.name, sortValue: (r) => r.name },
                  { key: 'beds', header: 'Beds in use', render: (r) => percent(r.occupancy_rate), sortValue: (r) => r.occupancy_rate },
                  { key: 'stay', header: 'Average stay', render: (r) => days(r.average_length_of_stay_days), sortValue: (r) => r.average_length_of_stay_days },
                  { key: 'readmissions', header: 'Readmissions', render: (r) => percent(r.readmission_rate), sortValue: (r) => r.readmission_rate },
                ]}
              />
            </section>
          )
        }
      </Guarded>
    </div>
  );
}
