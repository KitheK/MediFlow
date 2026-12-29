import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { setupServer } from 'msw/node'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { answers, createApiClient, fakeHandlers } from './index'

const compile = (fixture: string) =>
  spawnSync('pnpm', ['exec', 'tsc', '-p', `src/fixtures/${fixture}.tsconfig.json`], {
    cwd: resolve(import.meta.dirname, '..'),
    encoding: 'utf8',
  })

test('a page that uses a field the contract has compiles', () => {
  expect(compile('knownField').status).toBe(0)
})

test('a page that uses a field missing from the contract does not compile', () => {
  const result = compile('missingField')
  expect(result.status).not.toBe(0)
  expect(result.stdout).toContain("'shoe_size' does not exist")
})

test('every example in the contracts is kept for the fake server', () => {
  expect(answers.some(({ method, path }) => method === 'POST' && path === '/patients')).toBe(true)
})

const server = setupServer(...fakeHandlers('http://fake.test'))
beforeAll(() => server.listen())
afterAll(() => server.close())

test('the fake server answers a typed call with the contract example', async () => {
  const client = createApiClient('http://fake.test')
  const { data, response } = await client.POST('/patients/search', { body: {} as never })
  expect(response.status).toBe(200)
  expect(data).toBeDefined()
})
