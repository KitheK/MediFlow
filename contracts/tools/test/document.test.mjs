import assert from 'node:assert/strict'
import { test } from 'node:test'
import { follow, operations } from '../document.mjs'

const contract = {
  paths: { '/meals': { get: { responses: { 200: { $ref: '#/components/responses/Meals' } } } } },
  components: {
    responses: { Meals: { $ref: '#/components/responses/A~1B' }, 'A/B': { description: 'The meals' } },
  },
}

test('a response behind two references is found', () => {
  assert.deepEqual(operations(contract)[0].responses, [{ status: '200', response: { description: 'The meals' } }])
})

test('a reference to something missing finds nothing', () => {
  assert.equal(follow(contract, { $ref: '#/components/schemas/Gone' }), undefined)
})
