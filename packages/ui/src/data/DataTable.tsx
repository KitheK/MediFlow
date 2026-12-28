import { useState, type ReactNode } from 'react';
import { colors, fontSizes } from 'tokens';
import { EmptyState } from './EmptyState';

export type Column<Row> = {
  key: string;
  header: string;
  render: (row: Row) => ReactNode;
  sortValue?: (row: Row) => string | number;
};

type DataTableProps<Row> = {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowHeader: string;
  emptyTitle: string;
  emptyText?: string;
};

type Sort = { key: string; direction: 'ascending' | 'descending' } | null;

const { compare } = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

const cell = { padding: '8px 12px', textAlign: 'left', borderBottom: `1px solid ${colors.line}` } as const;

export function DataTable<Row>({ caption, columns, rows, rowKey, rowHeader, emptyTitle, emptyText }: DataTableProps<Row>) {
  const [sort, setSort] = useState<Sort>(null);
  const sorter = sort ? columns.find((c) => c.key === sort.key)?.sortValue : undefined;
  const shown = sort && sorter
    ? [...rows].sort((a, b) => {
        const x = sorter(a);
        const y = sorter(b);
        const order = typeof x === 'number' && typeof y === 'number' ? x - y : compare(String(x), String(y));
        return sort.direction === 'ascending' ? order : -order;
      })
    : rows;

  const toggle = (key: string) =>
    setSort((now) => (now?.key === key && now.direction === 'ascending' ? { key, direction: 'descending' } : { key, direction: 'ascending' }));

  if (rows.length === 0) {
    return <EmptyState icon="search" title={emptyTitle}>{emptyText}</EmptyState>;
  }

  const sortedColumn = sort ? columns.find((c) => c.key === sort.key) : undefined;

  return (
    <div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: fontSizes.body, color: colors.ink900 }}>
        <caption style={{ ...cell, fontWeight: 700, borderBottom: 'none' }}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                aria-sort={column.sortValue ? (sort?.key === column.key ? sort.direction : 'none') : undefined}
                style={cell}
              >
                {column.sortValue ? (
                  <button
                    type="button"
                    onClick={() => toggle(column.key)}
                    style={{ font: 'inherit', fontWeight: 700, color: 'inherit', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    {column.header}
                    {sort?.key === column.key && (
                      <span aria-hidden="true">{sort.direction === 'ascending' ? ' ▲' : ' ▼'}</span>
                    )}
                  </button>
                ) : (
                  column.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) =>
                column.key === rowHeader ? (
                  <th key={column.key} scope="row" style={{ ...cell, fontWeight: 400 }}>{column.render(row)}</th>
                ) : (
                  <td key={column.key} style={cell}>{column.render(row)}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {sort && sortedColumn ? `Sorted by ${sortedColumn.header}, ${sort.direction}` : ''}
      </div>
    </div>
  );
}
