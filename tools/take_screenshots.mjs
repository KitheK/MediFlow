import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { answers } from '../packages/api-client/src/generated/answers.ts';

const [build, out] = [process.argv[2], process.argv[3]];
const pages = JSON.parse(process.env.PAGES);
let site = 'http://localhost';
const NOW = Date.UTC(2026, 11, 28, 9);
const TALLEST = 6000;
const FULL_HEIGHT = `document.documentElement.scrollHeight + Math.max(0, ...[...document.querySelectorAll('*')]
  .filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight))`;
const SIZES = { phone: [390, 844, 2], computer: [1280, 800, 1] };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const PERSON = '019b5a00-0000-7000-8000-000000000101';
const HOSPITAL = '019b5a00-0000-7000-8000-000000000001';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const examples = answers.filter(({ status }) => status >= 200 && status < 300).map((answer) => ({
  ...answer,
  pattern: new RegExp(`^${answer.path.replace(/\{[^}]+\}/g, '[^/]+')}$`),
  unknowns: answer.path.split('{').length,
}));

let role = 'admin';
let [open, lastCall] = [0, 0];
const missing = new Set();

function example(method, url) {
  const [found] = examples
    .filter((answer) => answer.method === method && answer.pattern.test(url.pathname))
    .sort((a, b) => a.unknowns - b.unknowns);
  if (!Array.isArray(found?.body?.items)) return found;
  const items = url.searchParams.has('after') ? [] : found.body.items;
  return { ...found, body: { ...found.body, items, ...('next' in found.body ? { next: null } : {}) } };
}

function signIn(url) {
  const realm = `${site}/realms/mediflow`;
  if (url.pathname.endsWith('/.well-known/openid-configuration')) {
    return { body: { issuer: realm, authorization_endpoint: `${realm}/auth`, token_endpoint: `${realm}/token`, end_session_endpoint: `${realm}/logout`, jwks_uri: `${realm}/certs` } };
  }
  if (url.pathname.endsWith('/auth')) {
    return { to: `${url.searchParams.get('redirect_uri')}?code=made-up&state=${encodeURIComponent(url.searchParams.get('state'))}` };
  }
  const now = Math.floor(NOW / 1000);
  const person = role === 'patient' ? { given_name: 'Amara', family_name: 'Testwell' } : { given_name: 'Kim', family_name: 'Osei' };
  const claims = { iss: realm, aud: 'mediflow-web', sub: PERSON, iat: now, exp: now + 3600, preferred_username: 'made-up', ...person };
  return { body: { access_token: 'made-up', token_type: 'Bearer', expires_in: 3600, id_token: `${encode({ alg: 'none' })}.${encode(claims)}.made-up` } };
}

function answer(request, url) {
  if (url.pathname.startsWith('/realms/')) return signIn(url);
  const session = { person_id: PERSON, role, hospital_id: role === 'patient' ? null : HOSPITAL };
  if (url.pathname === '/api/session') return role === 'patient' ? { status: 403, body: {} } : { body: session };
  if (url.pathname === '/api/my/session') return { body: session };
  const found = example(request.method, url);
  if (found) return found;
  missing.add(`${request.method} ${url.pathname}`);
  return { status: 404, body: { code: 'not_found', message: 'No example answers this address.' } };
}

const server = createServer((request, response) => {
  open += 1;
  response.on('close', () => { open -= 1; lastCall = Date.now(); });
  request.resume();
  const url = new URL(request.url, site);
  const file = join(build, normalize(url.pathname));
  if (request.method === 'GET' && existsSync(file) && statSync(file).isFile()) {
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    response.end(readFileSync(file));
  } else if (request.headers['sec-fetch-mode'] === 'navigate' && !url.pathname.startsWith('/realms/')) {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(readFileSync(join(build, 'index.html')));
  } else {
    const { status = 200, body = null, to } = answer(request, url);
    response.writeHead(to ? 302 : status, { 'content-type': 'application/json', ...(to ? { location: to } : {}) });
    response.end(body === null ? undefined : JSON.stringify(body));
  }
});

async function openChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'mediflow-shots-'));
  const child = spawn(process.env.CHROME_BIN || 'google-chrome', ['--headless=new', '--no-sandbox', '--hide-scrollbars', '--force-prefers-reduced-motion', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i += 1) await pause(200);
  await pause(300);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  const waiting = new Map();
  let next = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const [resolve, reject] = waiting.get(message.id) ?? [];
    waiting.delete(message.id);
    if (message.error) reject?.(new Error(message.error.message));
    else resolve?.(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    next += 1;
    waiting.set(next, [resolve, reject]);
    setTimeout(() => reject(new Error(`${method} timed out`)), 30000).unref();
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  const close = async () => {
    socket.close();
    child.kill();
    await pause(500);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  return { send, close };
}

const { send, close } = await openChrome();
const ask = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

async function until(expression, what) {
  for (let i = 0; i < 100; i += 1) {
    if (await ask(expression).catch(() => false)) return;
    await pause(150);
  }
  throw new Error(`${what} never appeared, the page says: ${await ask('document.body.innerText.slice(0, 400)')}`);
}

async function settle() {
  for (let i = 0; i < 60; i += 1) {
    await pause(250);
    if (open === 0 && Date.now() - lastCall > 1200) break;
  }
  await ask('document.fonts.ready.then(() => true)');
}

async function take({ folder, name, address }, size) {
  const [width, height, deviceScaleFactor] = SIZES[size];
  const metrics = (tall) => send('Emulation.setDeviceMetricsOverride', { width, height: tall, deviceScaleFactor, mobile: size === 'phone' });
  role = folder.startsWith('patient/') ? 'patient' : 'admin';
  await metrics(height);
  await send('Page.navigate', { url: 'about:blank' });
  await until("location.href === 'about:blank'", 'a blank page');
  await send('Page.navigate', { url: `${site}${address}` });
  const ready = `!!document.querySelector('[data-testid="page"][data-folder="${folder}"]')`;
  const button = "[...document.querySelectorAll('button')].find((b) => b.textContent === 'Sign in' && location.pathname === '/login')";
  await until(`${ready} || !!${button}`, `${address} or the sign-in page`);
  if (!(await ask(ready))) await ask(`${button}.click()`);
  await until(ready, address);
  await settle();
  await metrics(Math.min(TALLEST, Math.max(height, await ask(FULL_HEIGHT))));
  await pause(400);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name}.${size}.png`), Buffer.from(data, 'base64'));
  console.log(`${name} on a ${size}`);
}

try {
  await new Promise((resolve) => server.listen(0, resolve));
  site = `http://localhost:${server.address().port}`;
  mkdirSync(out, { recursive: true });
  await send('Page.enable');
  await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const Real = Date; const shift = ${NOW} - Real.now(); globalThis.Date = class extends Real { constructor(...args) { super(...(args.length ? args : [Real.now() + shift])); } static now() { return Real.now() + shift; } }; }` });
  for (const page of pages) for (const size of Object.keys(SIZES)) await take(page, size);
  if (missing.size) console.log(`No example answers:\n${[...missing].join('\n')}`);
} finally {
  await close();
  server.closeAllConnections();
  server.close();
}
