import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = 4317;
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const vite = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
});
let viteLog = '';
vite.stdout.on('data', chunk => { viteLog += chunk; });
vite.stderr.on('data', chunk => { viteLog += chunk; });
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(viteLog || 'Vite did not start')), 30_000);
  vite.stdout.on('data', () => { if (viteLog.includes('localhost') || viteLog.includes('127.0.0.1')) { clearTimeout(timer); resolve(); } });
  vite.stderr.on('data', () => { if (viteLog.includes('localhost') || viteLog.includes('127.0.0.1')) { clearTimeout(timer); resolve(); } });
});

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
}).catch(error => { vite.kill(); throw error; });

try {
  await ready;
  const page = await browser.newPage({ permissions: ['camera'] });
  page.setDefaultTimeout(20_000);
  page.on('pageerror', error => console.log('PAGE', error.message));
  page.on('console', message => { if (message.type() === 'error') console.log('CONSOLE', message.text()); });
  await page.addInitScript(() => {
    const templates = new Set();
    let enrollment = null;
    let frames = 0;
    const status = () => ({
      ok: true, secure: true, models: true, configured: true, unlocked: true,
      enrolled: [...templates], ambiguous: [], marks: {}, today: '2026-12-08', kiosk: null,
    });
    globalThis.stillvoiceDesktop = {
      attendance(kind, input) {
        const answer = () => {
          if (kind === 'status' || kind === 'sync' || kind === 'setup' || kind === 'unlock') return status();
          if (kind === 'enrollStart') { enrollment = input?.studentId; frames = 0; return { ok: true, enrollmentId: 'enroll-1' }; }
          if (kind === 'enrollFrame') { frames += 1; return { ok: true, captured: Math.min(frames, 3), needed: 3, message: frames < 3 ? `${frames} of 3 clear frames` : '' }; }
          if (kind === 'enrollFinish') { templates.add(enrollment); return { ...status(), message: 'Face saved for Asha Nayak.' }; }
          if (kind === 'enrollCancel') return status();
          if (kind === 'removeTemplate') { templates.delete(input?.studentId); return status(); }
          if (kind === 'recall') {
            return templates.size
              ? { ok: true, code: 'named', name: 'Asha Nayak', roll: '12', message: 'Asha Nayak · 12' }
              : { ok: true, code: 'unknown', message: 'Not recognized' };
          }
          if (kind === 'mark') throw new Error('Name recall must not mark attendance.');
          return status();
        };
        return Promise.resolve(answer());
      },
    };
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  await button(page.locator('#startup'), 'Skip check-in').click();
  await page.getByRole('navigation', { name: 'Taskbar', exact: true }).waitFor();
  await button(page.getByRole('navigation', { name: 'Taskbar', exact: true }), 'Start').click();
  const menu = page.getByRole('region', { name: 'Start menu', exact: true });
  await button(menu, 'All apps').click();
  await button(menu, 'Class Roster').click();
  const roster = page.getByRole('region', { name: 'Class Roster window', exact: true });
  try {
    await roster.waitFor();
    await roster.getByLabel('Name', { exact: true }).fill('Asha Nayak', { timeout: 8_000 });
  } catch (error) {
    console.log('ROSTER TEXT:\n' + await roster.innerText().catch(() => 'no roster text'));
    console.log('LABELS:\n' + await roster.locator('label').evaluateAll(nodes => nodes.map(node => node.textContent)).catch(() => 'no labels'));
    throw error;
  }
  await roster.getByLabel('Class', { exact: true }).fill('10A');
  await roster.getByLabel('Roll number').fill('12');
  await button(roster, 'Add student').click();
  await roster.getByRole('heading', { name: 'Asha Nayak', exact: true }).waitFor();
  await button(roster, 'Capture face for Asha Nayak').click();
  await roster.getByText('Face saved for Asha Nayak.').waitFor();
  await roster.getByText('Face enrolled').waitFor();
  await roster.getByRole('combobox', { name: 'Filter by class' }).selectOption('10A');
  await button(roster, 'Recall names').click();
  await roster.locator('.recall-tag.is-named').getByText('Asha Nayak · 12').waitFor();
  await button(roster, 'Stop recall').click();
  await roster.locator('.recall-stage.is-live').waitFor({ state: 'hidden' });
  await button(roster, 'Remove face').click();
  await roster.getByText('Face enrolled').waitFor({ state: 'hidden' });
  await button(roster, 'Recall names').click();
  await roster.locator('.recall-tag').getByText('Not recognized').waitFor();
  await button(roster, 'Stop recall').click();
  assert.equal(await roster.locator('video').evaluate(element => element.srcObject === null), true);
  console.log('PASS roster capture, name label, and face removal');
} finally {
  await browser.close();
  vite.kill();
}
