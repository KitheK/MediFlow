import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { expect, test } from 'vitest';
import { Icon, iconTable, type IconName } from './index';

const webRoot = resolve(import.meta.dirname, '../../../../apps/web');
const names = Object.keys(iconTable) as IconName[];

test('no icon has two meanings', () => {
  const shapes = Object.values(iconTable);
  expect(new Set(shapes).size).toBe(shapes.length);
});

test('the table names the meanings the mock-ups approved', () => {
  for (const name of ['patients', 'staff', 'equipment', 'settings', 'open', 'archive', 'readmitted', 'lengthOfStay', 'recovery', 'satisfaction', 'showPassword']) {
    expect(names).toContain(name);
  }
});

test.each(names)('%s beside a word is hidden from screen readers', (name) => {
  const { container } = render(<button type="button"><Icon name={name} />Word</button>);
  const svg = container.querySelector('svg')!;
  expect(svg).toHaveAttribute('aria-hidden', 'true');
  expect(svg).not.toHaveAttribute('role');
});

test.each(names)('%s on its own has a spoken name', async (name) => {
  const { container } = render(<Icon name={name} label="Spoken" />);
  const svg = screen.getByRole('img', { name: 'Spoken' });
  expect(svg).not.toHaveAttribute('aria-hidden');
  expect((await axe(container)).violations).toEqual([]);
});

test('the browser tab shows the app mark, with no missing files', () => {
  const html = readFileSync(resolve(webRoot, 'index.html'), 'utf8');
  const links = [...html.matchAll(/(?:href|src)="(\/[^"]+)"/g)].map((m) => m[1]).filter((p) => !p.startsWith('/src/'));
  expect(links).toContain('/favicon.ico');
  for (const link of links) {
    expect(existsSync(resolve(webRoot, 'public', link.slice(1))), link).toBe(true);
  }
});

test('the manifest lists icons that exist', () => {
  const manifest = JSON.parse(readFileSync(resolve(webRoot, 'public/manifest.json'), 'utf8'));
  for (const icon of manifest.icons) {
    expect(existsSync(resolve(webRoot, 'public', icon.src)), icon.src).toBe(true);
  }
});
