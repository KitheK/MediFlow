import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lintContracts, loadContracts } from '../contracts.mjs'
import { startFakeServer } from '../fake.mjs'
import { folder, sample } from './folder.mjs'

const start = async (t, contracts) => {
  const root = await folder(t, contracts ?? { 'sample.yaml': await sample() })
  const server = await startFakeServer(await loadContracts(root))
  t.after(() => server.close())
  return server.url
}

const follow = (contract, node) => node.$ref?.startsWith('#')
  ? node.$ref.slice(2).split('/').reduce((at, key) => at[key], contract) : node

test('the fake server answers every example in the sample contract', async (t) => {
  const url = await start(t)
  const [{ contract }] = await loadContracts(await folder(t, { 'sample.yaml': await sample() }))
  let answered = 0
  for (const [path, item] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      for (const [status, listed] of Object.entries(operation.responses ?? {})) {
        const response = follow(contract, listed)
        for (const [type, media] of Object.entries(response.content ?? {})) {
          for (const [name, example] of Object.entries(media.examples)) {
            const got = await fetch(url + path.replace('{meal_id}', '019b5a00-0000-7000-8000-000000000001'), {
              method: method.toUpperCase(), headers: { Prefer: `code=${status}, example=${name}` } })
            const { value } = follow(contract, example)
            assert.equal(got.status, Number(status), `${method} ${path} ${name}`)
            assert.ok(got.headers.get('content-type').startsWith(type))
            assert.deepEqual(type === 'application/json' ? await got.json() : await got.text(), value)
            answered += 1
          }
        }
      }
    }
  }
  assert.equal(answered, 22)
})

test('without being told, it answers the first success', async (t) => {
  const url = await start(t)
  const page = await fetch(`${url}/meals?limit=20`)
  assert.equal(page.status, 200)
  assert.equal((await page.json()).items[0].title, 'Lentil soup')
  assert.equal((await fetch(`${url}/meals`, { method: 'POST', body: '{}' })).status, 201)
})

test('an address without a placeholder wins', async (t) => {
  const answer = await fetch(`${await start(t)}/meals/today`)
  assert.equal(await answer.text(), 'Lentil soup')
})

test('a success without a body has none', async (t) => {
  const answer = await fetch(`${await start(t)}/meals/1`, { method: 'DELETE' })
  assert.equal(answer.status, 204)
  assert.equal(await answer.text(), '')
})

test('an example can be asked for by name alone', async (t) => {
  const url = await start(t)
  const last = await fetch(`${url}/meals`, { headers: { Prefer: 'example=last_page' } })
  assert.deepEqual(await last.json(), { items: [], next: null })
  const outdated = await fetch(`${url}/meals/1`, { method: 'PATCH', headers: { Prefer: 'example=outdated_version' } })
  assert.equal(outdated.status, 409)
})

test('what the contract lacks is refused in the shared error shape', async (t) => {
  const url = await start(t)
  for (const [path, method, prefer, status, code] of [
    ['/drinks', 'GET', '', 404, 'not_in_contract'],
    ['/meals', 'PUT', '', 404, 'not_in_contract'],
    ['/meals', 'GET', 'example=nothing', 400, 'no_such_example'],
    ['/meals', 'GET', 'code=418', 400, 'no_such_example'],
  ]) {
    const answer = await fetch(url + path, { method, headers: { Prefer: prefer } })
    const body = await answer.json()
    assert.equal(answer.status, status)
    assert.equal(body.code, code)
    assert.equal(typeof body.message, 'string')
  }
})

test('it answers from several contracts at once', async (t) => {
  const drinks = await sample()
  drinks.paths = { '/drinks': { ...drinks.paths['/meals/today'] } }
  drinks.paths['/drinks'].get.operationId = 'list_drinks'
  const contracts = { 'meals.yaml': await sample(), 'drinks.yaml': drinks }
  assert.deepEqual(await lintContracts(await folder(t, contracts)), [])
  const url = await start(t, contracts)
  assert.equal((await fetch(`${url}/drinks`)).status, 200)
  assert.equal((await fetch(`${url}/meals`)).status, 200)
})
