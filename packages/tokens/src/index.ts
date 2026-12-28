import { contrastRatio } from './contrast';

export const colors = {
  teal900: '#083f3d',
  teal700: '#0b5f5c',
  teal50: '#e2efed',
  marigold900: '#6b4a00',
  marigold500: '#f2b33d',
  marigold100: '#fdf1d6',
  ink900: '#16302f',
  ink600: '#4e6361',
  border: '#7d918f',
  line: '#d3dddb',
  mist: '#f3f6f5',
  paper: '#ffffff',
  success700: '#1d6b3a',
  success50: '#e3f2e7',
  danger700: '#a31d1d',
} as const;

export const fontFamily = "'Atkinson Hyperlegible', system-ui, sans-serif";

export const fontSizes = { small: 14, body: 16, reading: 18, large: 20, heading: 28, display: 32 } as const;

export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48 } as const;

export type TextPair = readonly [text: keyof typeof colors, background: keyof typeof colors];

export const textPairs: readonly TextPair[] = [
  ['ink900', 'paper'],
  ['ink900', 'mist'],
  ['ink900', 'teal50'],
  ['ink900', 'marigold100'],
  ['ink900', 'marigold500'],
  ['ink600', 'paper'],
  ['ink600', 'mist'],
  ['paper', 'teal700'],
  ['paper', 'teal900'],
  ['teal700', 'paper'],
  ['teal700', 'mist'],
  ['teal700', 'teal50'],
  ['teal900', 'paper'],
  ['teal900', 'mist'],
  ['marigold900', 'marigold100'],
  ['success700', 'paper'],
  ['success700', 'success50'],
  ['danger700', 'paper'],
  ['danger700', 'mist'],
];

export function pairRatio([text, background]: TextPair): number {
  return contrastRatio(colors[text], colors[background]);
}
