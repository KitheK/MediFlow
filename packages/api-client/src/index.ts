import createClient from 'openapi-fetch'
import type { paths } from './generated/paths'

export type { paths } from './generated/paths'
export { answers } from './generated/answers'
export { fakeHandlers } from './fakeHandlers'

export const createApiClient = (baseUrl: string, init: Parameters<typeof createClient>[0] = {}) =>
  createClient<paths>({ ...init, baseUrl })
