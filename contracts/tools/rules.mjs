import { follow, operations, step } from './document.mjs'

const JSON_TYPE = 'application/json'
const FHIR_TYPE = 'application/fhir+json'
const PERSONAL = /^(q|query|search|name|address)$|_name$|birth|dob|phone|email|diagnos/
const NOT_FOR = /(^|_)(dos(e|es|age|ing)|alerts?|advi[cs]e|recommend(s|ed|ation|ations)?)(_|$)/
const BIRTH_DATE = /^(dob|birth_date|date_of_birth)$/
const isSuccess = ({ status }) => /^2\d\d$/.test(status)
const isError = ({ status }) => /^[45]\d\d$/.test(status)
const snake = (name) => name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()

const choicesOf = (schema) =>
  (schema?.oneOf ?? schema?.anyOf ?? []).filter((choice) => choice.type !== 'null')

function isShared(contract, node, name, section = 'schemas') {
  while (node?.$ref) {
    if (node.$ref === `#/components/${section}/${name}`) return true
    node = step(contract, node)
  }
  const choices = choicesOf(node)
  return choices.length > 0 && choices.every((choice) => isShared(contract, choice, name, section))
}

function isDate(contract, node) {
  const schema = follow(contract, node)
  const choices = choicesOf(schema)
  return schema?.format === 'date' || (choices.length > 0 && choices.every((choice) => isDate(contract, choice)))
}

function fieldsOf(contract, node) {
  const schema = follow(contract, node) ?? {}
  const fields = new Map()
  const add = (name, values, required) => {
    const known = fields.get(name) ?? { values: [], required: false }
    fields.set(name, { values: [...known.values, ...values], required: known.required || required })
  }
  for (const [name, value] of Object.entries(schema.properties ?? {})) add(name, [value], false)
  for (const name of schema.required ?? []) add(name, [], true)
  for (const part of schema.allOf ?? []) {
    for (const [name, { values, required }] of fieldsOf(contract, part)) add(name, values, required)
  }
  const branches = choicesOf(schema).map((choice) => fieldsOf(contract, choice))
  for (const name of new Set(branches.flatMap((branch) => [...branch.keys()]))) {
    add(name, branches.flatMap((branch) => branch.get(name)?.values ?? []),
      branches.every((branch) => branch.get(name)?.required))
  }
  return fields
}

const hasVersion = (contract, schema) => {
  const version = fieldsOf(contract, schema).get('version')
  return Boolean(version?.required) && version.values.length > 0
    && version.values.every((value) => isShared(contract, value, 'Version'))
}

function isList(contract, node) {
  const schema = follow(contract, node)
  return [schema?.type].flat().includes('array') || fieldsOf(contract, schema).has('items')
    || [...(schema?.allOf ?? []), ...choicesOf(schema)].some((part) => isList(contract, part))
}

function isPage(contract, node) {
  if (isShared(contract, node, 'Page')) return true
  const schema = follow(contract, node)
  const choices = choicesOf(schema)
  return (schema?.allOf ?? []).some((part) => isPage(contract, part))
    || (choices.length > 0 && choices.every((choice) => isPage(contract, choice)))
}

function partsOf(contract, node) {
  const schema = follow(contract, node)
  return schema ? [schema, ...[...(schema.allOf ?? []), ...choicesOf(schema)]
    .flatMap((part) => partsOf(contract, part))] : []
}

function* unlisted(contract, schemas, value) {
  if (value === null || typeof value !== 'object') return
  const parts = schemas.flatMap((schema) => partsOf(contract, schema))
  if (Array.isArray(value)) {
    const items = parts.map((part) => part.items).filter(Boolean)
    for (const item of value) yield* unlisted(contract, items, item)
    return
  }
  const isOpen = parts.some((part) => part.additionalProperties || part.patternProperties)
  const fields = parts.flatMap((part) => Object.entries(part.properties ?? {}))
  for (const [name, inner] of Object.entries(value)) {
    const known = fields.filter(([field]) => field === name).map(([, schema]) => schema)
    if (known.length) yield* unlisted(contract, known, inner)
    else if (!isOpen && fields.length) yield name
  }
}

function* examples({ operation, responses: listed }, contract) {
  const messages = [['the request', follow(contract, operation.requestBody)],
    ...listed.map(({ status, response }) => [`response ${status}`, response])]
  for (const [where, message] of messages) {
    for (const media of Object.values(message?.content ?? {})) {
      for (const [name, example] of Object.entries(media.examples ?? {})) {
        for (const field of unlisted(contract, [media.schema], follow(contract, example)?.value)) {
          yield `${where}: the example ${name} has ${field}, which its shape doesn't list`
        }
      }
    }
  }
}

function* formats(contract, name, value) {
  const words = snake(name)
  const isTime = isShared(contract, value, 'Time')
  if (/^id$|_id$/.test(words) && !isShared(contract, value, 'Id')) yield `${name} must use the shared Id`
  if (/_ids$/.test(words) && !isShared(contract, follow(contract, value)?.items, 'Id')) {
    yield `${name} must be a list of the shared Id`
  }
  if (/_at$/.test(words) && !isTime) yield `${name} must use the shared Time`
  if (BIRTH_DATE.test(words) && !isDate(contract, value)) yield `${name} must use format: date`
  else if (/_date$/.test(words) && !isTime && !isDate(contract, value)) {
    yield `${name} must use format: date, or the shared Time if it is a moment`
  }
}

function* purpose({ path, operation }) {
  const words = [operation.operationId ?? '', path].map((name) => snake(name).replace(/[^a-z0-9]+/g, '_'))
  if (words.some((name) => NOT_FOR.test(name))) {
    yield 'MediFlow is not for dose advice, alerts or advice to patients, so no operation may offer them'
  }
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
    yield* formats(contract, name, schema)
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
    if (!isList(contract, schema)) continue
    if (!isPage(contract, schema)) yield 'a list must use the shared Page'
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
      for (const problem of formats(contract, name, value)) yield `${where}.${problem}`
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
    for (const rule of [purpose, callers, parameters, responses, examples, versions, pages]) {
      for (const problem of rule(entry, rule === callers ? allowed : contract)) {
        yield `${entry.method} ${entry.path}: ${problem}`
      }
    }
  }
  yield* shapes(contract, contract, '')
}

export function* redefined(contract, common) {
  for (const [section, shapes] of Object.entries(common.components)) {
    for (const name of Object.keys(contract.components?.[section] ?? {})) {
      if (Object.hasOwn(shapes, name)) yield `components.${section}.${name} is already defined in common.yaml`
    }
  }
}
