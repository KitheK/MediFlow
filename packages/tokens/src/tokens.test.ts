import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { colors, fontFamily, fontSizes, pairRatio, spacing, textPairs } from './index';
import { contrastRatio } from './contrast';

const css = readFileSync(resolve(import.meta.dirname, 'tokens.css'), 'utf8');

function cssName(key: string): string {
  return key.replace(/([a-z])(\d)/, '$1-$2').replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
}

test('contrast ratio matches known values', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
});

test.each(textPairs.map((pair) => [pair.join(' on '), pair] as const))(
  '%s passes WCAG AA',
  (_name, pair) => {
    expect(pairRatio(pair)).toBeGreaterThanOrEqual(4.5);
  },
);

test('the main colours are the ones approved in the design', () => {
  expect(colors).toMatchObject({
    teal700: '#0b5f5c',
    marigold500: '#f2b33d',
    ink900: '#16302f',
    mist: '#f3f6f5',
  });
});

test('the stylesheet has no value that the code lacks', () => {
  const known = [
    ...Object.keys(colors).map((key) => `--color-${cssName(key)}`),
    ...Object.keys(fontSizes).map((key) => `--font-size-${key}`),
    ...Object.keys(spacing).map((key) => `--space-${key}`),
    '--font-family',
  ];
  expect([...css.matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1]).sort()).toEqual(known.sort());
});

test('every colour in the code is in the stylesheet with the same value', () => {
  for (const [key, value] of Object.entries(colors)) {
    expect(css).toContain(`--color-${cssName(key)}: ${value};`);
  }
});

test('sizes, spacing and font in the code are in the stylesheet', () => {
  for (const [key, value] of Object.entries(fontSizes)) {
    expect(css).toContain(`--font-size-${key}: ${value}px;`);
  }
  for (const [key, value] of Object.entries(spacing)) {
    expect(css).toContain(`--space-${key}: ${value}px;`);
  }
  expect(css).toContain(`--font-family: ${fontFamily};`);
});

test('lettering loads from the installed package, not an outside address', () => {
  expect(css).not.toMatch(/https?:|\/\//);
  const imports = [...css.matchAll(/@import '([^']+)'/g)].map((match) => match[1]);
  expect(imports.length).toBeGreaterThan(0);
  for (const file of imports) {
    expect(file.startsWith('@fontsource/atkinson-hyperlegible/')).toBe(true);
    expect(readFileSync(resolve(import.meta.dirname, '../node_modules', file), 'utf8')).toContain('font-face');
  }
});
