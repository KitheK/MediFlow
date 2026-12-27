import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import manifest from '../package.json';

test('each folder is offered separately, and there is no way to load them all at once', () => {
  expect(Object.keys(manifest.exports).sort()).toEqual(['./data', './forms', './icons', './overlays']);
});

test.each(Object.entries(manifest.exports))('%s leads to a file that exists', (_name, file) => {
  expect(existsSync(resolve(import.meta.dirname, '..', file))).toBe(true);
});
