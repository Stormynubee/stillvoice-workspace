import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { localize } from '../src/core/shell.mjs';

assert.equal(localize('hi', 'Founder'), 'संस्थापक');
assert.equal(localize('or', 'Founder'), 'ପ୍ରତିଷ୍ଠାତା');
assert.equal(localize('hi', 'Founded by Hansraj Tiwari'), 'Hansraj Tiwari द्वारा स्थापित');
assert.equal(localize('or', 'Founded by Hansraj Tiwari'), 'Hansraj Tiwariଙ୍କ ଦ୍ୱାରା ପ୍ରତିଷ୍ଠିତ');
assert.equal(localize('hi', 'Founder of StillVoice Workspace'), 'StillVoice Workspace के संस्थापक');

const root = fileURLToPath(new URL('../', import.meta.url));
const port = 4318;
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const vite = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
});
let viteLog = '';
vite.stdout.on('data', chunk => { viteLog += chunk; });
vite.stderr.on('data', chunk => { viteLog += chunk; });
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(viteLog || 'Vite did not start')), 30_000);
  const check = () => {
    if (viteLog.includes('127.0.0.1')) { clearTimeout(timer); resolve(); }
  };
  vite.stdout.on('data', check);
  vite.stderr.on('data', check);
});
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  await ready;
  const page = await browser.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('.boot-byline').getByText('Hansraj Tiwari').waitFor();
  assert.equal(await page.locator('.startup-credit').innerText(), 'Founded by Hansraj Tiwari');
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  await button(page.locator('#startup'), 'Skip check-in').click();
  await page.getByRole('navigation', { name: 'Taskbar', exact: true }).waitFor();
  async function launch(name) {
    await button(page.getByRole('navigation', { name: 'Taskbar', exact: true }), 'Start').click();
    const menu = page.getByRole('region', { name: 'Start menu', exact: true });
    await button(menu, 'All apps').click();
    await button(menu, name).click();
    return page.getByRole('region', { name: `${name} window`, exact: true });
  }
  const settings = await launch('Settings');
  await settings.getByText('Founded by Hansraj Tiwari', { exact: true }).waitFor();
  const about = await launch('About PC');
  await about.getByText('Founder', { exact: true }).waitFor();
  await about.getByText('Hansraj Tiwari', { exact: true }).waitFor();
  await about.getByText('Founder of StillVoice Workspace', { exact: true }).waitFor();
  console.log('PASS founder credit on boot, Settings, and About PC');
} finally {
  await browser.close();
  vite.kill();
}
