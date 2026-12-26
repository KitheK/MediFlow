import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { bundle, createConfig, lint, parseYaml } from '@redocly/openapi-core'
import { operations } from './document.mjs'
import { breaches, hidden, redefined } from './rules.mjs'

const config = await createConfig({
  rules: Object.fromEntries([
    'struct',
    'no-unresolved-refs',
    'no-identical-paths',
    'no-path-trailing-slash',
    'path-not-include-query',
    'path-parameters-defined',
    'operation-operationId',
    'operation-operationId-unique',
    'operation-parameters-unique',
    'operation-summary',
    'no-enum-type-mismatch',
    'no-invalid-media-type-examples',
    'no-invalid-schema-examples',
    'no-invalid-parameter-examples',
  ].map((rule) => [rule, 'error'])),
})

export const defaultRoot = join(import.meta.dirname, '..')

async function listed(root) {
  try {
    return (await readdir(join(root, 'openapi'))).sort()
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

const isContract = (name) => name.endsWith('.yaml')

async function builtInProblems(root, file) {
  const found = await lint({ ref: file, config })
  return found.map(({ message, location: [place] }) => {
    const line = place?.start?.line ? `:${place.start.line}` : ''
    const source = place?.source?.absoluteRef
    const elsewhere = source && source !== file ? `${relative(root, source)}${line}: ` : ''
    return `${elsewhere ? '' : line}: ${elsewhere}${place?.pointer ?? ''} ${message}`
  })
}

const open = async (file) => (await bundle({ ref: file, config })).bundle.parsed

export async function lintContracts(root = defaultRoot) {
  const commonFile = join(root, 'common.yaml')
  const problems = (await builtInProblems(root, commonFile)).map((problem) => `common.yaml${problem}`)
  if (problems.length) return problems
  const common = parseYaml(await readFile(commonFile, 'utf8'))
  const allowed = { roles: common.components.schemas.Role.enum, services: common.components.schemas.Service.enum }
  const ids = new Map()
  const addresses = new Map()
  for (const name of await listed(root)) {
    if (!isContract(name)) {
      problems.push(`${name}: only files ending in .yaml belong here, so this one would be skipped`)
      continue
    }
    const file = join(root, 'openapi', name)
    const text = await readFile(file, 'utf8')
    let raw
    let builtIn
    try {
      raw = parseYaml(text)
      if (!String(raw?.openapi).startsWith('3.1.')) throw new Error('it must use OpenAPI 3.1')
      builtIn = await builtInProblems(root, file)
    } catch (error) {
      problems.push(`${name}: ${error.message.split('\n')[0]}`)
      continue
    }
    if (builtIn.length) {
      problems.push(...builtIn.map((problem) => `${name}${problem}`))
      continue
    }
    problems.push(...[...hidden(raw), ...redefined(raw, common)].map((problem) => `${name}: ${problem}`))
    const contract = await open(file)
    problems.push(...[...breaches(contract, allowed)].map((problem) => `${name}: ${problem}`))
    for (const { method, path, operation } of operations(contract)) {
      const address = `${method} ${path.replaceAll(/\{[^}]+\}/g, '{}')}`
      for (const [seen, key, shown] of [
        [ids, operation.operationId, operation.operationId],
        [addresses, address, `${method} ${path}`],
      ]) {
        if (seen.has(key) && seen.get(key) !== name) problems.push(`${name}: ${shown} is already in ${seen.get(key)}`)
        else seen.set(key, name)
      }
    }
  }
  return problems
}

export async function loadContracts(root = defaultRoot) {
  const names = (await listed(root)).filter(isContract)
  return Promise.all(names.map(async (name) => ({ name, contract: await open(join(root, 'openapi', name)) })))
}
