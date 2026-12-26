import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { lintContracts } from '../contracts.mjs'
import { folder } from './folder.mjs'

test('the contract shown in the README passes the check', async (t) => {
  const page = await readFile(join(import.meta.dirname, '..', '..', 'README.md'), 'utf8')
  const [, shown] = /```yaml\r?\n([\s\S]*?)```/.exec(page)
  assert.deepEqual(await lintContracts(await folder(t, { 'wards.yaml': shown })), [])
})
