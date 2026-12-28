import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { expect, test } from 'vitest';
import { pairRatio } from 'tokens';
import { DataTable, EmptyState, Heading, StatusLabel, statuses, type Column } from './index';

type Row = { id: string; name: string; beds: number };
const rows: Row[] = [
  { id: '1', name: 'Bravo ward', beds: 12 },
  { id: '2', name: 'Alpha ward', beds: 30 },
  { id: '3', name: 'Charlie ward', beds: 5 },
];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Ward', render: (r) => r.name, sortValue: (r) => r.name },
  { key: 'beds', header: 'Beds', render: (r) => r.beds, sortValue: (r) => r.beds },
  { key: 'status', header: 'State', render: () => <StatusLabel kind="done">Open</StatusLabel> },
];
const table = (data = rows) => (
  <DataTable caption="Wards" columns={columns} rows={data} rowKey={(r) => r.id} rowHeader="name" emptyTitle="No wards" emptyText="Add one." />
);
const names = () => screen.getAllByRole('rowheader').map((c) => c.textContent);

test('the table is named, and each cell is tied to its headers', async () => {
  const { container } = render(table());
  expect(screen.getByRole('table', { name: 'Wards' })).toBeInTheDocument();
  expect(screen.getAllByRole('columnheader')).toHaveLength(3);
  expect(names()).toEqual(['Bravo ward', 'Alpha ward', 'Charlie ward']);
  expect((await axe(container)).violations).toEqual([]);
});

test('sorting works with the keyboard and is announced', async () => {
  const user = userEvent.setup();
  render(table());
  await user.tab();
  expect(screen.getByRole('button', { name: 'Ward' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(names()).toEqual(['Alpha ward', 'Bravo ward', 'Charlie ward']);
  expect(screen.getByRole('columnheader', { name: /Ward/ })).toHaveAttribute('aria-sort', 'ascending');
  expect(screen.getByRole('status')).toHaveTextContent('Sorted by Ward, ascending');
  await user.keyboard(' ');
  expect(names()).toEqual(['Charlie ward', 'Bravo ward', 'Alpha ward']);
  expect(screen.getByRole('columnheader', { name: /Ward/ })).toHaveAttribute('aria-sort', 'descending');
  expect(screen.getByRole('columnheader', { name: 'Beds' })).toHaveAttribute('aria-sort', 'none');
});

test('sorting ignores capitals and accents, as a person would', async () => {
  const user = userEvent.setup();
  const wards = ['Zulu', 'alpha', 'Émile', 'Fern'].map((name) => ({ id: name, name, beds: 1 }));
  render(table(wards));
  await user.click(screen.getByRole('button', { name: 'Ward' }));
  expect(names()).toEqual(['alpha', 'Émile', 'Fern', 'Zulu']);
});

test('the arrow on a sorted column is not read out', async () => {
  const user = userEvent.setup();
  render(table());
  await user.click(screen.getByRole('button', { name: 'Ward' }));
  expect(screen.getByRole('button', { name: 'Ward' })).toHaveAccessibleName('Ward');
});

test('sorting numbers compares values, not text', async () => {
  const user = userEvent.setup();
  render(table());
  await user.click(screen.getByRole('button', { name: 'Beds' }));
  expect(within(screen.getAllByRole('row')[1]).getByRole('rowheader')).toHaveTextContent('Charlie ward');
});

test('a table with no rows shows an empty state instead', () => {
  render(table([]));
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByRole('heading', { name: 'No wards' })).toBeInTheDocument();
  expect(screen.getByText('Add one.')).toBeInTheDocument();
});

test.each(Object.keys(statuses) as (keyof typeof statuses)[])('%s status has an icon and a word, not just a colour', (kind) => {
  const { container } = render(<StatusLabel kind={kind}>Word</StatusLabel>);
  expect(container).toHaveTextContent('Word');
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

test('no two statuses share an icon, and each is readable', () => {
  const icons = Object.values(statuses).map((s) => s.icon);
  expect(new Set(icons).size).toBe(icons.length);
  for (const s of Object.values(statuses)) {
    expect(pairRatio([s.text, s.background])).toBeGreaterThanOrEqual(4.5);
  }
});

test('headings use the level asked for', () => {
  render(<Heading level={2}>Beds</Heading>);
  expect(screen.getByRole('heading', { level: 2, name: 'Beds' })).toBeInTheDocument();
});

test('an empty state is accessible and may offer an action', async () => {
  const { container } = render(<EmptyState icon="patients" title="No patients" action={<button type="button">Add</button>} />);
  expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  expect((await axe(container)).violations).toEqual([]);
});
