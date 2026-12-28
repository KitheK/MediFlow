import { HttpResponse, http } from 'msw'
import { answers } from './generated/answers'

const toMswPath = (path: string) => path.replace(/\{([^}]+)\}/g, ':$1')

export const fakeHandlers = (baseUrl = '') => {
  const chosen = new Map<string, (typeof answers)[number]>()
  for (const answer of answers) {
    const key = `${answer.method} ${answer.path}`
    const held = chosen.get(key)
    if (!held && answer.status >= 200 && answer.status < 300) chosen.set(key, answer)
  }
  return [...chosen.values()].map(({ method, path, status, body }) =>
    http[method.toLowerCase() as 'get'](`${baseUrl}${toMswPath(path)}`, () =>
      body === null ? new HttpResponse(null, { status }) : HttpResponse.json(body, { status })))
}
