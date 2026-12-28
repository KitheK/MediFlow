import { contrastRatio } from './contrast';

export const colors = {
  teal700: '#0f5f5c',
  teal600: '#127570',
  teal50: '#e6f4f3',
  marigold500: '#f2a900',
  marigold100: '#fff3d1',
  ink900: '#17212b',
  ink600: '#4a5866',
  paper: '#ffffff',
  mist: '#f4f7f8',
  danger700: '#a31d1d',
  success700: '#1d6b3a',
} as const;

export const fontFamily = "'Atkinson Hyperlegible', system-ui, sans-serif";

export const fontSizes = { small: 14, body: 16, large: 20, heading: 28, display: 36 } as const;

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
  ['paper', 'teal600'],
  ['teal700', 'paper'],
  ['teal700', 'teal50'],
  ['danger700', 'paper'],
  ['success700', 'paper'],
];

export function pairRatio([text, background]: TextPair): number {
  return contrastRatio(colors[text], colors[background]);
}
