import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createPairingMiddleware } from '../server/pairing.mjs';
import { createStaticServer, listen } from '../server/index.mjs';

const browser = await chromium.launch({ headless: true, channel: process.env.STILLVOICE_CHROME_CHANNEL || 'chrome' });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
const page = await context.newPage();
const pairingMiddleware = createPairingMiddleware();
const server = createStaticServer({ pairingMiddleware });
const port = await listen(server, { host: '127.0.0.1', port: 0 });
const base = `http://127.0.0.1:${port}`;
try {
  const closed = await page.request.get(base + '/phone/companion/state');
  assert.equal(closed.status(), 401);
  const denied = await page.request.get(base + '/admin');
  assert.equal(denied.status(), 404);
  await page.goto(base + '/phone/companion', { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Companion' }).waitFor();
  await page.getByText('Energise breathing is only on the PC, sitting down.').waitFor();
  assert.equal(await page.getByRole('button', { name: /wim|energise/i }).count(), 0);
  const manifest = await page.evaluate(async () => (await fetch('/companion.webmanifest')).json());
  assert.equal(manifest.name, 'StillVoice Companion');
  assert.equal(manifest.display, 'standalone');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.getByRole('button', { name: 'Too much' }).click();
  await page.getByText('Find one thing you can see.').waitFor();
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Cyclic sigh' }).waitFor();
  await page.getByRole('button', { name: 'Cyclic sigh' }).click();
  console.log('PASS phone companion renders, stays offline, and hides energise breathing');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
