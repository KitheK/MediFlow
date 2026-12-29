import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { DataTable, Heading, type Column } from 'ui/data';
import { shortDay } from './figures';

export type TrendRow = { day: string; occupancy_rate: number; admissions: number; discharges: number };
export type Series = { key: 'occupancy' | 'admissions' | 'discharges'; label: string; dash: string; shape: 'circle' | 'square' };

const value = (row: TrendRow, key: Series['key']) => (key === 'occupancy' ? Math.round(row.occupancy_rate * 1000) / 10 : row[key]);

const Marker = (shape: Series['shape']) =>
  function MarkerDot({ cx, cy, stroke }: { cx?: number; cy?: number; stroke?: string }) {
    if (cx === undefined || cy === undefined) return null;
    return shape === 'circle' ? (
      <circle cx={cx} cy={cy} r={4} fill="#ffffff" stroke={stroke} strokeWidth={2} />
    ) : (
      <rect x={cx - 4} y={cy - 4} width={8} height={8} fill={stroke} />
    );
  };

type Props = { title: string; unit: string; rows: TrendRow[]; series: Series[]; tableCaption: string };

export function TrendChart({ title, unit, rows, series, tableCaption }: Props) {
  const data = rows.map((row) => ({ day: shortDay(row.day), ...Object.fromEntries(series.map((s) => [s.key, value(row, s.key)])) }));
  const columns: Column<TrendRow>[] = [
    { key: 'day', header: 'Day', render: (row) => shortDay(row.day), sortValue: (row) => row.day },
    ...series.map((s) => ({
      key: s.key,
      header: `${s.label} (${unit})`,
      render: (row: TrendRow) => String(value(row, s.key)),
      sortValue: (row: TrendRow) => value(row, s.key),
    })),
  ];
  return (
    <section className="figures-card" aria-labelledby={`chart-${series[0].key}`}>
      <Heading level={3} id={`chart-${series[0].key}`}>{title}</Heading>
      <div className="figures-chart" aria-hidden="true">
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="2 4" />
            <XAxis dataKey="day" tick={{ fontSize: 14 }} minTickGap={16} />
            <YAxis tick={{ fontSize: 14 }} width={40} />
            <Legend />
            {series.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={`${s.label} (${s.dash ? 'dashed' : 'solid'} line, ${s.shape})`}
                stroke="#0b5f5c"
                strokeWidth={2}
                strokeDasharray={s.dash}
                dot={Marker(s.shape)}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <DataTable caption={tableCaption} columns={columns} rows={rows} rowKey={(row) => row.day} rowHeader="day" emptyTitle="No days to show" />
    </section>
  );
}
