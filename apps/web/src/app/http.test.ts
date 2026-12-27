import config from '../../vite.config';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function serverAddress() {
  vi.resetModules();
  return (await import('./http')).default.defaults.baseURL;
}

test('requests go to the address the page came from', async () => {
  vi.stubEnv('REACT_APP_API_URL', undefined);

  expect(await serverAddress()).toBe('');
});

test('REACT_APP_API_URL sends requests to another server', async () => {
  vi.stubEnv('REACT_APP_API_URL', 'https://server.example');

  expect(await serverAddress()).toBe('https://server.example');
  expect(config.envPrefix).toContain('REACT_APP_');
});

test('in development the web app passes /api on to the local server', () => {
  expect(config.server?.proxy).toMatchObject({ '/api': { target: 'http://127.0.0.1:8000' } });
});
