import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openBrowser() {
  const profile = mkdtempSync(join(tmpdir(), 'mediflow-chrome-'));
  const binary = process.env.CHROME_BIN || 'chromium';
  const child = spawn(binary, ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let port;
  for (let i = 0; i < 100 && !port; i += 1) {
    await pause(200);
    try {
      port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    } catch {
      port = undefined;
    }
  }
  if (!port) throw new Error('browser did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  let next = 0;
  const waiting = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Page.javascriptDialogOpening') {
      send('Page.handleJavaScriptDialog', { accept: true, promptText: 'Passkey' }).catch(() => {});
    }
    if (message.id && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      next += 1;
      waiting.set(next, { resolve, reject });
      setTimeout(() => reject(new Error(`${method} timed out`)), 30000).unref();
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  }
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const currentUrl = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page').url;

  const waitFor = async (check, what) => {
    for (let i = 0; i < 100; i += 1) {
      const value = await check().catch(() => undefined);
      if (value) return value;
      await pause(200);
    }
    throw new Error(`timed out waiting for ${what}: ${await evaluate("document.body.innerHTML.replace(/<script[\\s\\S]*?<\\/script>/g, \"\").replace(/\\s+/g, \" \").slice(0, 800)").catch(() => "")} ${await currentUrl()}`);
  };

  await send('Network.enable');
  await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('WebAuthn.enable', { enableUI: false });
  await send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });

  return {
    async goto(url) {
      await send('Page.navigate', { url });
    },
    currentUrl,
    waitFor,
    async setCookies(setCookieHeaders) {
      for (const header of setCookieHeaders) {
        const [pair, ...attributes] = header.split(';').map((part) => part.trim());
        const separator = pair.indexOf('=');
        const cookie = { name: pair.slice(0, separator), value: pair.slice(separator + 1), url: 'http://localhost/', secure: true };
        for (const attribute of attributes) {
          if (attribute.toLowerCase().startsWith('path=')) cookie.path = attribute.slice(5);
          if (attribute.toLowerCase() === 'httponly') cookie.httpOnly = true;
        }
        await send('Network.setCookie', cookie);
      }
    },
    clearCookies: () => send('Network.clearBrowserCookies'),
    waitForElement: (selector) => waitFor(() => evaluate(`document.readyState === 'complete' && !!document.querySelector(${JSON.stringify(selector)})`), selector),
    click: (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`),
    fill: (selector, value) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; return true; })()`),
    async run(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async close() {
      socket.close();
      child.kill();
      await pause(300);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}
