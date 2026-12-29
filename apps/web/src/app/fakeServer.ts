import { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import api from './http';
import type { SignInManager } from './oidc';

export const TOKEN = 'token-for-kim';

export function startFakeServer({ role = 'admin' } = {}) {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const reply = (status: number, data: unknown) => {
      const response = { status, data, statusText: '', headers: new AxiosHeaders(), config };
      if (status < 400) return response;
      throw new AxiosError(`Request failed with status code ${status}`, undefined, config, null, response);
    };
    if (config.headers.Authorization !== `Bearer ${TOKEN}`) return reply(401, { detail: 'Not authenticated' });
    const session = { person_id: '019b5a00-0000-7000-8000-000000000101', role, hospital_id: null };
    if (config.url === '/api/session') return role === 'patient' ? reply(403, {}) : reply(200, session);
    if (config.url === '/api/my/session') return role === 'patient' ? reply(200, session) : reply(403, {});
    return reply(404, { detail: 'Not Found' });
  };
}

export function fakeManager({ state, fails = false }: { state?: string; fails?: boolean } = {}) {
  return {
    signinRedirect: vi.fn().mockResolvedValue(undefined),
    signinRedirectCallback: vi.fn(async () => {
      if (fails) throw new Error('refused');
      return { access_token: TOKEN, state, profile: { given_name: 'Kim', family_name: 'Osei' } };
    }),
    removeUser: vi.fn().mockResolvedValue(undefined),
    signoutRedirect: vi.fn().mockResolvedValue(undefined),
  } as unknown as SignInManager & { [K in keyof SignInManager]: ReturnType<typeof vi.fn> };
}
