import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { lintContracts } from '../contracts.mjs'
import { folder, sample } from './folder.mjs'

const problemsAfter = async (t, change) => {
  const contract = await sample()
  change(contract)
  return lintContracts(await folder(t, { 'sample.yaml': contract }))
}

const json = (response) => response.content['application/json']
const meal = (contract) => contract.components.schemas.Meal.properties
const list = (contract) => contract.paths['/meals'].get
const one = (contract) => contract.paths['/meals/{meal_id}'].get

const twoShapes = (contract, operation) => {
  const { schemas } = contract.components
  schemas.PlainMeal = structuredClone(schemas.Meal)
  schemas.CostedMeal = structuredClone(schemas.Meal)
  schemas.CostedMeal.required.push('cost')
  schemas.CostedMeal.properties.cost = { type: 'integer' }
  json(operation.responses['200']).schema = {
    oneOf: [{ $ref: '#/components/schemas/PlainMeal' }, { $ref: '#/components/schemas/CostedMeal' }] }
}

test('the sample contract follows every rule', async (t) => {
  assert.deepEqual(await problemsAfter(t, () => {}), [])
})

test('a folder with no contracts yet passes', async (t) => {
  const root = await folder(t, {})
  assert.deepEqual(await lintContracts(root), [])
  await rm(join(root, 'openapi'), { recursive: true })
  assert.deepEqual(await lintContracts(root), [])
})

const broken = {
  'an operation without an operationId': [
    (c) => delete list(c).operationId, /operationId/],
  'an example ID that is not version 7': [
    (c) => { c.components.examples.Soup.value.id = '019b5a00-0000-4000-8000-000000000001' }, /pattern/],
  'an example time that is not UTC': [
    (c) => { c.components.examples.Soup.value.changed_at = '2026-12-26T09:30:00+01:00' }, /pattern/],
  'an example with a field the shape lacks': [
    (c) => { c.components.examples.Soup.value.salary = 1 }, /salary/],
  'an item in a page example with a field the shape lacks': [
    (c) => { json(list(c).responses['200']).examples.first_page.value.items[0].salary = 1 }, /salary/],
  'an example with a field that neither of two shapes has': [
    (c) => { twoShapes(c, one(c)); c.components.examples.Soup.value.salary = 1 }, /salary/],
  'a reference that leads nowhere': [
    (c) => { meal(c).title = { $ref: '#/components/schemas/Nothing' } }, /resolve/i],
  'operations hidden behind a reference': [
    (c) => { c.components.pathItems = { Hidden: { get: { operationId: 'hidden', summary: 'Hidden', responses: { 200: { description: 'Yes' } } } } }
      c.paths['/hidden'] = { $ref: '#/components/pathItems/Hidden' } }, /\/hidden.*written out/],
  'a reference that leads to itself': [
    (c) => { c.components.schemas.Loop = { $ref: '#/components/schemas/Loop' }
      meal(c).chef_id = { $ref: '#/components/schemas/Loop' } }, /Loop|resolve|circular/i],
  'an older OpenAPI version': [
    (c) => { c.openapi = '3.0.3' }, /3\.1/],
}

for (const [name, [breakIt, expected]] of Object.entries(broken)) {
  test(`refuses ${name}`, async (t) => {
    const problems = await problemsAfter(t, breakIt)
    assert.ok(problems.some((problem) => expected.test(problem)), `expected ${expected} in:\n${problems.join('\n')}`)
    assert.ok(problems.every((problem) => problem.startsWith('sample.yaml')), problems.join('\n'))
  })
}

test('refuses an empty file', async (t) => {
  const problems = await lintContracts(await folder(t, { 'sample.yaml': '' }))
  assert.match(problems.join('\n'), /^sample\.yaml.*3\.1/)
})

test('refuses one operationId or address in two contracts', async (t) => {
  const second = await sample()
  second.paths = { '/meals/{id}': { get: one(second), parameters: [
    { ...second.paths['/meals/{meal_id}'].parameters[0], name: 'id' }] } }
  const problems = await lintContracts(await folder(t, { 'a.yaml': await sample(), 'b.yaml': second }))
  assert.ok(problems.some((p) => /b\.yaml.*get_meal.*a\.yaml/.test(p)), problems.join('\n'))
  assert.ok(problems.some((p) => /b\.yaml.*GET \/meals\/\{id\}.*a\.yaml/.test(p)), problems.join('\n'))
})

test('refuses a file it would otherwise skip', async (t) => {
  const problems = await lintContracts(await folder(t, { 'meals.yml': 'openapi: 3.1.0' }))
  assert.match(problems.join('\n'), /meals\.yml.*\.yaml/)
})

test('refuses a file that is not YAML', async (t) => {
  const problems = await lintContracts(await folder(t, { 'sample.yaml': 'a: [' }))
  assert.equal(problems.length, 1)
  assert.match(problems[0], /^sample\.yaml: unexpected end of the stream/)
})

test('the command fails on a broken contract and passes on a good one', async (t) => {
  const run = (root) => spawnSync(process.execPath, [join(import.meta.dirname, '..', 'check.mjs'), root], { encoding: 'utf8' })
  const contract = await sample()
  const good = run(await folder(t, { 'sample.yaml': contract }))
  assert.equal(good.status, 0, good.stdout + good.stderr)
  assert.match(good.stdout, /1 contract/)
  delete list(contract).operationId
  const bad = run(await folder(t, { 'sample.yaml': contract }))
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, /operationId/)
})
