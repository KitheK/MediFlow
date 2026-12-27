import { createServer } from 'node:http'
import { follow, operations } from './document.mjs'

const JSON_TYPE = 'application/json'

const refuse = (status, code, message) =>
  ({ status, headers: { 'content-type': JSON_TYPE }, body: JSON.stringify({ code, message }) })

const pattern = (path) => new RegExp(`^${path.split(/\{[^}]+\}/).map(escape).join('([^/]+)')}$`)

function escape(text) {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
}

const placeholdersLast = (path) => path.replaceAll(/\{[^}]+\}/g, '\uffff')

function answersOf(contract, { responses }) {
  return responses.flatMap(({ status, response }) => {
    const content = Object.entries(response.content ?? {})
    if (content.length === 0) return [{ status: Number(status), headers: {}, body: '' }]
    return content.flatMap(([type, media]) => Object.entries(media.examples ?? {}).map(([name, example]) => {
      const { value } = follow(contract, example)
      const isText = typeof value === 'string' && !type.endsWith('json')
      return {
        name,
        status: Number(status),
        headers: { 'content-type': type },
        body: isText ? value : JSON.stringify(value),
      }
    }))
  })
}

export function createFake(contracts) {
  const known = contracts
    .flatMap(({ contract }) => operations(contract).map((entry) => ({
      method: entry.method,
      sortKey: placeholdersLast(entry.path),
      pattern: pattern(entry.path),
      answers: answersOf(contract, entry),
    })))
    .sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1))

  return ({ method, path, prefer = '' }) => {
    const address = path.split('?')[0]
    const operation = known.find((entry) => entry.method === method && entry.pattern.test(address))
    if (!operation) return refuse(404, 'not_in_contract', 'No contract has this method and address.')
    const code = /\bcode=(\d{3})\b/.exec(prefer)?.[1]
    const example = /\bexample="?([^",;\s]+)/.exec(prefer)?.[1]
    const answer = operation.answers
      .filter(({ status }) => (code ? status === Number(code) : example || (status >= 200 && status < 300)))
      .find(({ name }) => !example || name === example)
    if (!answer) return refuse(400, 'no_such_example', 'The contract has no such example for this operation.')
    const { status, headers, body } = answer
    return { status, headers, body }
  }
}

export async function startFakeServer(contracts, port = 0) {
  const answer = createFake(contracts)
  const server = createServer((request, response) => {
    request.resume()
    const { status, headers, body } = answer({
      method: request.method, path: request.url, prefer: request.headers.prefer })
    response.writeHead(status, headers).end(body)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    }),
  }
}
