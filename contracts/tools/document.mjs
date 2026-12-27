export const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']

export const step = (contract, { $ref }) => $ref.slice(2).split('/')
  .map((part) => decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~'))
  .reduce((at, key) => at?.[key], contract)

export function follow(contract, node) {
  while (node?.$ref) node = step(contract, node)
  return node
}

export function* hidden(contract) {
  for (const [path, item] of Object.entries(contract.paths ?? {})) {
    if (item?.$ref) yield `${path} must be written out here and not behind a $ref, so its callers can be read`
  }
}

export function operations(contract) {
  return Object.entries(contract.paths ?? {}).flatMap(([path, item]) =>
    METHODS.filter((method) => item[method]).map((method) => ({
      path,
      method: method.toUpperCase(),
      operation: item[method],
      parameters: [...(item.parameters ?? []), ...(item[method].parameters ?? [])],
      responses: Object.entries(item[method].responses ?? {})
        .map(([status, response]) => ({ status, response: follow(contract, response) })),
    })))
}
