import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { openBrowser } from './browser.mjs';

test('a button is clicked only after the script behind it has loaded', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/late.js') {
      setTimeout(() => {
        response.setHeader('content-type', 'text/javascript');
        response.end("document.querySelector('#go').addEventListener('click', () => { document.body.dataset.clicked = 'yes'; });");
      }, 1500);
      return;
    }
    response.setHeader('content-type', 'text/html');
    response.end('<body><button id="go">Go</button><script type="module" src="/late.js"></script></body>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await openBrowser();
  try {
    await browser.goto(`http://127.0.0.1:${server.address().port}/`);
    await browser.waitForElement('#go');
    await browser.click('#go');
    await browser.waitForElement('body[data-clicked="yes"]');
  } finally {
    await browser.close().catch(() => {});
    server.closeAllConnections();
    server.close();
  }
});
