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
const add = (contract) => contract.paths['/meals'].post
const one = (contract) => contract.paths['/meals/{meal_id}'].get
const change = (contract) => contract.paths['/meals/{meal_id}'].patch
const remove = (contract) => contract.paths['/meals/{meal_id}'].delete
const saveBody = (contract) => json(change(contract).requestBody).schema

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

test('a list of medicines is not taken for advice', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => { list(c).operationId = 'list_medicines' }), [])
})

const broken = {
  'an operation that works out a dose': [
    (c) => { list(c).operationId = 'suggest_dose' }, /GET \/meals: .*not for/],
  'an operation that raises an alert, in FHIR style': [
    (c) => { list(c).operationId = 'raiseAlert' }, /GET \/meals: .*not for/],
  'an address that gives advice': [
    (c) => {
      c.paths['/patient-advice'] = c.paths['/meals/today']
      delete c.paths['/meals/today']
    }, /GET \/patient-advice: .*not for/],
  'an operation without a list of callers': [
    (c) => delete list(c)['x-callers'], /GET \/meals: .*x-callers/],
  'an empty list of roles': [
    (c) => { list(c)['x-callers'] = { roles: [] } }, /GET \/meals: .*x-callers/],
  'a role that does not exist': [
    (c) => { list(c)['x-callers'] = { roles: ['porter'] } }, /porter/],
  'a role listed twice': [
    (c) => { list(c)['x-callers'] = { roles: ['nurse', 'nurse'] } }, /twice/],
  'a service that does not exist': [
    (c) => { remove(c)['x-callers'] = { services: ['kitchen'] } }, /kitchen/],
  'roles and services on one operation': [
    (c) => { list(c)['x-callers'] = { roles: ['nurse'], services: ['mpi'] } }, /exactly one/],
  'a public operation without a reason': [
    (c) => { c.paths['/meals/today'].get['x-callers'] = { public: true } }, /reason/],
  'a misspelled kind of caller': [
    (c) => { list(c)['x-callers'] = { role: ['nurse'] } }, /exactly one/],
  'an operation without an operationId': [
    (c) => delete list(c).operationId, /operationId/],
  'an ID that is not the shared ID': [
    (c) => { meal(c).id = { type: 'string' } }, /Meal.*id .*shared Id/],
  'a linked ID that is not the shared ID': [
    (c) => { meal(c).chef_id = { type: ['string', 'null'] } }, /chef_id .*shared Id/],
  'a list of IDs that are not shared IDs': [
    (c) => { meal(c).chef_ids = { type: 'array', items: { type: 'string' } } }, /chef_ids .*shared Id/],
  'an ID in the address that is not the shared ID': [
    (c) => { c.paths['/meals/{meal_id}'].parameters[0].schema = { type: 'string' } }, /meal_id .*shared Id/],
  'a home-made UUID': [
    (c) => { meal(c).chef = { type: 'string', format: 'uuid' } }, /shared Id/],
  'a home-made time': [
    (c) => { meal(c).changed_at = { type: 'string', format: 'date-time' } }, /shared Time/],
  'a shared name given a new meaning': [
    (c) => { c.components.schemas.Id = { type: 'string' } }, /Id .*common\.yaml/],
  'an example ID that is not version 7': [
    (c) => { c.components.examples.Soup.value.id = '019b5a00-0000-4000-8000-000000000001' }, /pattern/],
  'an example time that is not UTC': [
    (c) => { c.components.examples.Soup.value.changed_at = '2026-12-26T09:30:00+01:00' }, /pattern/],
  'an example with a field the shape lacks': [
    (c) => { c.components.examples.Soup.value.salary = 1 }, /salary/],
  'a page example with a field the shape lacks': [
    (c) => { json(list(c).responses['200']).examples.last_page.value.total = 1 }, /total/],
  'a nested object in a page example with a field the shape lacks': [
    (c) => {
      meal(c).kitchen = { allOf: [{ type: 'object', properties: { floor: { type: 'integer' } } }] }
      json(list(c).responses['200']).examples.first_page.value.items[0].kitchen = { floor: 1, salary: 2 }
    }, /salary/],
  'a request example with a field the shape lacks': [
    (c) => { json(add(c).requestBody).schema = { allOf: [{ $ref: '#/components/schemas/NewMeal' }] }
      json(add(c).requestBody).examples = { soup: { value: { title: 'Soup', salary: 1 } } } }, /salary/],
  'an item in a page example with a field the shape lacks': [
    (c) => { json(list(c).responses['200']).examples.first_page.value.items[0].salary = 1 }, /salary/],
  'an example with a field that neither of two shapes has': [
    (c) => { twoShapes(c, one(c)); c.components.examples.Soup.value.salary = 1 }, /salary/],
  'a response without an example': [
    (c) => delete json(one(c).responses['200']).examples, /GET \/meals\/\{meal_id\}: .*200.*example/],
  'an example without a value': [
    (c) => { json(one(c).responses['200']).examples = { soup: { summary: 'Soup' } } }, /200.*example/],
  'an error with a shape of its own': [
    (c) => { one(c).responses['404'] = { description: 'Gone', content: { 'application/json': {
      schema: { type: 'object', properties: { oops: { type: 'string' } } }, examples: { gone: { value: { oops: 'gone' } } } } } } },
    /404 .*shared Error/],
  'an error without a body': [
    (c) => { one(c).responses['404'] = { description: 'Gone' } }, /404 .*shared Error/],
  'an operation that never says 401': [
    (c) => delete one(c).responses['401'], /401/],
  'an operation that never says 403': [
    (c) => delete one(c).responses['403'], /403/],
  'an operation with no success': [
    (c) => delete one(c).responses['200'], /success/],
  'a response without an exact status': [
    (c) => { one(c).responses.default = { $ref: '../common.yaml#/components/responses/NotFound' } }, /default.*exact status/],
  'a save without a version': [
    (c) => { saveBody(c).required = []; delete saveBody(c).properties.version }, /PATCH .*version/],
  'a save with an optional version': [
    (c) => { saveBody(c).required = ['title'] }, /PATCH .*version/],
  'a save with a home-made version': [
    (c) => { saveBody(c).properties.version = { type: 'string' } }, /PATCH .*version/],
  'a save that never says 409': [
    (c) => delete change(c).responses['409'], /PATCH .*409/],
  'a 409 that never means an outdated version': [
    (c) => { change(c).responses['409'] = { description: 'Taken', content: { 'application/json': {
      schema: { $ref: '../common.yaml#/components/schemas/Error' },
      examples: { taken: { value: { code: 'taken', message: 'It is taken.' } } } } } } }, /409.*outdated_version/],
  'a POST that sends a version but never says 409': [
    (c) => { json(add(c).requestBody).schema = structuredClone(saveBody(c)) }, /POST \/meals: .*409/],
  'a record that can be saved but is opened without its version': [
    (c) => { json(one(c).responses['200']).schema = { type: 'object', properties: { title: { type: 'string' } } }
      json(one(c).responses['200']).examples = { soup: { value: { title: 'Soup' } } } }, /GET \/meals\/\{meal_id\}: .*version/],
  'a list without pages': [
    (c) => { json(list(c).responses['200']).schema = { type: 'array', items: { type: 'string' } }
      json(list(c).responses['200']).examples = { all: { value: ['Soup'] } } }, /GET \/meals: .*Page/],
  'items without the shared page': [
    (c) => { json(list(c).responses['200']).schema.allOf.shift()
      for (const example of Object.values(json(list(c).responses['200']).examples)) delete example.value.next }, /GET \/meals: .*Page/],
  'a page without the shared parameters': [
    (c) => { list(c).parameters.pop() }, /GET \/meals: .*After/],
  'a name in the address': [
    (c) => { list(c).parameters.push({ name: 'last_name', in: 'query', schema: { type: 'string' } }) }, /last_name.*address/],
  'a free search in the address': [
    (c) => { list(c).parameters.push({ name: 'q', in: 'query', schema: { type: 'string' } }) }, /q .*address/],
  'a birth date in the address': [
    (c) => { list(c).parameters.push({ name: 'birthDate', in: 'query', schema: { type: 'string' } }) }, /birthDate.*address/],
  'a reference that leads nowhere': [
    (c) => { meal(c).title = { $ref: '#/components/schemas/Nothing' } }, /resolve/i],
  'a home-made version on the second of two shapes': [
    (c) => { twoShapes(c, one(c)); c.components.schemas.CostedMeal.properties.version = { type: 'integer' } },
    /GET \/meals\/\{meal_id\}: .*version/],
  'a second shape without a version': [
    (c) => { twoShapes(c, one(c)); c.components.schemas.CostedMeal.required.shift(); c.components.schemas.CostedMeal.required.shift() },
    /GET \/meals\/\{meal_id\}: .*version/],
  'a shared version given a second meaning': [
    (c) => { json(change(c).requestBody).schema = { allOf: [saveBody(c), { type: 'object', properties: { version: { type: 'string' } } }] } },
    /PATCH .*version/],
  'a POST where only one of two bodies sends a version': [
    (c) => { json(add(c).requestBody).schema = { oneOf: [json(add(c).requestBody).schema, structuredClone(saveBody(c))] } },
    /POST \/meals: .*409/],
  'a list hidden in one of two shapes': [
    (c) => { json(one(c).responses['200']).schema = { oneOf: [
      json(one(c).responses['200']).schema, { type: 'array', items: { type: 'string' } }] } }, /GET \/meals\/\{meal_id\}: .*Page/],
  'IDs in the address that are not shared IDs': [
    (c) => { list(c).parameters.push({ name: 'chef_ids', in: 'query', schema: { type: 'array', items: { type: 'string' } } }) },
    /GET \/meals: chef_ids .*shared Id/],
  'a moment written as plain text': [
    (c) => { meal(c).changed_at = { type: 'string' } }, /changed_at .*shared Time/],
  'a moment in the address written as plain text': [
    (c) => { list(c).parameters.push({ name: 'served_at', in: 'query', schema: { type: 'string' } }) }, /GET \/meals: served_at .*shared Time/],
  'a date written as plain text': [
    (c) => { meal(c).first_served_date = { type: 'string' } }, /first_served_date .*format: date/],
  'a birth date written as plain text': [
    (c) => { meal(c).date_of_birth = { type: 'string' } }, /date_of_birth .*format: date/],
  'a birth date written as a moment': [
    (c) => { meal(c).birthDate = { $ref: '../common.yaml#/components/schemas/Time' } }, /birthDate .*format: date/],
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

test('accepts two shapes for two roles when both carry the version', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => twoShapes(c, one(c))), [])
})

test('accepts two page shapes for two roles', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => {
    const media = json(list(c).responses['200'])
    const costed = structuredClone(media.schema)
    costed.allOf[1].properties.items.items = { type: 'object', required: ['cost'], properties: { cost: { type: 'integer' } } }
    media.schema = { oneOf: [media.schema, costed] }
    media.examples = { costs: { value: { items: [{ cost: 3 }], next: null } } }
  }), [])
})

test('accepts a version that another part of the shape requires', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => {
    const { properties } = saveBody(c)
    json(change(c).requestBody).schema = { allOf: [{ type: 'object', properties }, { type: 'object', required: ['version'] }] }
  }), [])
})

test('accepts plain dates, and shared times under a date name', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => {
    meal(c).date_of_birth = { type: ['string', 'null'], format: 'date' }
    meal(c).first_served_date = { oneOf: [{ type: 'string', format: 'date' }, { type: 'null' }] }
    meal(c).recordedDate = { $ref: '../common.yaml#/components/schemas/Time' }
  }), [])
})

test('accepts example fields that a shape leaves open', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => {
    meal(c).tags = { type: 'object', additionalProperties: { type: 'string' } }
    c.components.examples.Soup.value.tags = { spice: 'mild' }
  }), [])
})

test('accepts another name for the shared ID', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => {
    c.components.schemas.ChefId = { $ref: '../common.yaml#/components/schemas/Id' }
    c.components.schemas.MaybeChefId = { anyOf: [{ $ref: '#/components/schemas/ChefId' }, { type: 'null' }] }
    meal(c).chef_id = { $ref: '#/components/schemas/MaybeChefId' }
  }), [])
})

test('refuses an empty file', async (t) => {
  const problems = await lintContracts(await folder(t, { 'sample.yaml': '' }))
  assert.match(problems.join('\n'), /^sample\.yaml.*3\.1/)
})

test('accepts FHIR errors in the FHIR format', async (t) => {
  assert.deepEqual(await problemsAfter(t, (c) => {
    one(c).responses['404'] = { description: 'Not found', content: { 'application/fhir+json': {
      schema: { type: 'object', properties: { resourceType: { const: 'OperationOutcome' } } },
      examples: { missing: { value: { resourceType: 'OperationOutcome' } } } } } }
  }), [])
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
  delete list(contract)['x-callers']
  const bad = run(await folder(t, { 'sample.yaml': contract }))
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, /x-callers/)
})
