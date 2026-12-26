import { follow, operations, step } from './document.mjs'

const JSON_TYPE = 'application/json'
const FHIR_TYPE = 'application/fhir+json'
const PERSONAL = /^(q|query|search|name|address)$|_name$|birth|dob|phone|email|diagnos/
const isSuccess = ({ status }) => /^2\d\d$/.test(status)
const isError = ({ status }) => /^[45]\d\d$/.test(status)
const snake = (name) => name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()

function isShared(contract, node, name, section = 'schemas') {
  while (node?.$ref) {
    if (node.$ref === `#/components/${section}/${name}`) return true
    node = step(contract, node)
  }
  const choices = node?.oneOf ?? node?.anyOf
  const real = choices?.filter((choice) => choice.type !== 'null') ?? []
  return real.length > 0 && real.every((choice) => isShared(contract, choice, name, section))
}

function fieldsOf(contract, node) {
  const schema = follow(contract, node) ?? {}
  const required = new Set(schema.required)
  const fields = new Map(Object.entries(schema.properties ?? {}).map(([name, value]) => [name, { value }]))
  for (const part of schema.allOf ?? []) {
    for (const [name, field] of fieldsOf(contract, part)) {
      if (field.required) required.add(name)
      if (!fields.has(name)) fields.set(name, field)
    }
  }
  const branches = (schema.oneOf ?? schema.anyOf ?? [])
    .filter((branch) => branch.type !== 'null')
    .map((branch) => fieldsOf(contract, branch))
  for (const [name, field] of branches[0] ?? []) {
    if (!branches.every((branch) => branch.has(name))) continue
    if (branches.every((branch) => branch.get(name).required)) required.add(name)
    if (!fields.has(name)) fields.set(name, field)
  }
  return new Map([...fields].map(([name, { value }]) => [name, { value, required: required.has(name) }]))
}

const hasVersion = (contract, schema) => {
  const version = fieldsOf(contract, schema).get('version')
  return Boolean(version?.required) && isShared(contract, version.value, 'Version')
}

function* callers({ operation }, allowed) {
  const listed = operation['x-callers']
  const kinds = Object.keys(listed ?? {})
  if (kinds.length !== 1 || !['roles', 'services', 'public'].includes(kinds[0])) {
    yield 'x-callers must have exactly one of roles, services or public'
    return
  }
  const [kind] = kinds
  const names = listed[kind]
  if (kind === 'public') {
    if (typeof names !== 'string' || !names.trim()) yield 'x-callers: public must give the reason in words'
    return
  }
  if (!Array.isArray(names) || names.length === 0) {
    yield `x-callers: ${kind} must list at least one name`
    return
  }
  for (const name of names) {
    if (!allowed[kind].includes(name)) yield `x-callers: ${name} is not one of ${allowed[kind].join(', ')}`
  }
  if (new Set(names).size !== names.length) yield 'x-callers lists the same name twice'
}

function* parameters({ parameters: listed }, contract) {
  for (const node of listed) {
    const { name, in: place, schema } = follow(contract, node)
    if (!['path', 'query'].includes(place)) continue
    if (PERSONAL.test(snake(name))) {
      yield `${name} may hold personal details, so send it in the body and not in the address`
    }
    if (/^id$|_id$/.test(snake(name)) && !isShared(contract, schema, 'Id')) {
      yield `${name} must use the shared Id`
    }
  }
}

function* responses({ operation, responses: listed }, contract) {
  if (!listed.some(isSuccess)) yield 'it needs a success response'
  for (const { status, response } of listed) {
    if (!/^[1-5]\d\d$/.test(status)) yield `response ${status} must be an exact status`
    const content = Object.entries(response.content ?? {})
    for (const [type, media] of content) {
      const examples = Object.values(media.examples ?? {}).map((example) => follow(contract, example))
      if (examples.length === 0 || examples.some((example) => example?.value === undefined)) {
        yield `response ${status} (${type}) needs an example with a value under examples`
      }
    }
    if (!isError({ status })) continue
    const isRight = ([type, media]) =>
      type === FHIR_TYPE || (type === JSON_TYPE && isShared(contract, media.schema, 'Error'))
    if (content.length === 0 || !content.every(isRight)) yield `response ${status} must use the shared Error`
  }
  if (operation['x-callers']?.public) return
  for (const needed of ['401', '403']) {
    if (!listed.some(({ status }) => status === needed)) yield `it needs a ${needed} response`
  }
}

function* versions({ method, path, operation, responses: listed }, contract) {
  const body = follow(contract, operation.requestBody)?.content?.[JSON_TYPE]?.schema
  const isSave = ['PUT', 'PATCH'].includes(method)
  if (isSave && !hasVersion(contract, body)) yield 'a save must require the shared version in its body'
  if (isSave || fieldsOf(contract, body).has('version')) {
    const outdated = listed.find(({ status }) => status === '409')
    const examples = Object.values(outdated?.response.content?.[JSON_TYPE]?.examples ?? {})
    if (!examples.some((example) => follow(contract, example)?.value?.code === 'outdated_version')) {
      yield 'it needs a 409 response with an example whose code is outdated_version'
    }
  }
  const canBeSaved = contract.paths[path].put ?? contract.paths[path].patch
  if (!isSave && !(method === 'GET' && canBeSaved)) return
  for (const { status, response } of listed.filter(isSuccess)) {
    const schema = response.content?.[JSON_TYPE]?.schema
    if (schema && !hasVersion(contract, schema)) {
      yield `response ${status} must require the shared version, so the record can be saved again`
    }
  }
}

function* pages({ parameters: listed, responses: answers }, contract) {
  for (const { response } of answers.filter(isSuccess)) {
    const schema = response.content?.[JSON_TYPE]?.schema
    const fields = fieldsOf(contract, schema)
    const isList = [follow(contract, schema)?.type].flat().includes('array')
    if (!isList && !fields.has('items')) continue
    const parts = [schema, ...(follow(contract, schema)?.allOf ?? [])]
    if (!parts.some((part) => isShared(contract, part, 'Page'))) yield 'a list must use the shared Page'
    for (const name of ['Limit', 'After']) {
      if (!listed.some((node) => isShared(contract, node, name, 'parameters'))) {
        yield `a list must take the shared ${name} parameter`
      }
    }
  }
}

function* shapes(contract, node, where) {
  if (node === null || typeof node !== 'object') return
  for (const [format, name] of [['uuid', 'Id'], ['date-time', 'Time']]) {
    if (node.format === format && where !== `components.schemas.${name}`) {
      yield `${where} must use the shared ${name}`
    }
  }
  if (node.properties && typeof node.properties === 'object') {
    for (const [name, value] of Object.entries(node.properties)) {
      const isOne = /^id$|_id$/.test(snake(name)) && !isShared(contract, value, 'Id')
      const isMany = /_ids$/.test(snake(name)) && !isShared(contract, follow(contract, value)?.items, 'Id')
      if (isOne || isMany) yield `${where}.${name} must use the shared Id`
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (!['example', 'examples'].includes(key) || where.endsWith('.properties')) {
      yield* shapes(contract, value, where ? `${where}.${key}` : key)
    }
  }
}

export function* breaches(contract, allowed) {
  for (const entry of operations(contract)) {
    for (const rule of [callers, parameters, responses, versions, pages]) {
      for (const problem of rule(entry, rule === callers ? allowed : contract)) {
        yield `${entry.method} ${entry.path}: ${problem}`
      }
    }
  }
  yield* shapes(contract, contract, '')
}

export function* hidden(contract) {
  for (const [path, item] of Object.entries(contract.paths ?? {})) {
    if (item?.$ref) yield `${path} must be written out here and not behind a $ref, so its callers can be read`
  }
}

export function* redefined(contract, common) {
  for (const [section, shapes] of Object.entries(common.components)) {
    for (const name of Object.keys(contract.components?.[section] ?? {})) {
      if (Object.hasOwn(shapes, name)) yield `components.${section}.${name} is already defined in common.yaml`
    }
  }
}
