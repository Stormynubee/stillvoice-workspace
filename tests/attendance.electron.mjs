import assert from 'node:assert/strict';
import { access, mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';

assert.equal(process.platform, 'win32');
const root = fileURLToPath(new URL('../', import.meta.url));
await access(join(root, 'dist', 'attendance-kiosk.html'));
const profile = await mkdtemp(join(tmpdir(), 'stillvoice-attendance-ui-'));
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const value = String(server.address().port);
    server.close(error => error ? reject(error) : resolve(value));
  });
});
let electron;
try {
  const roaming = join(profile, 'AppData', 'Roaming');
  const local = join(profile, 'AppData', 'Local');
  electron = await _electron.launch({
    cwd: root, args: ['.', '--mode=dev', `--user-data-dir=${profile}`], timeout: 30_000,
    env: { ...process.env, APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: profile, STILLVOICE_LAN: '0', STILLVOICE_PORT: port },
  });
  const page = await electron.firstWindow();
  page.setDefaultTimeout(15_000);
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  await button(page, 'Skip check-in').click();
  async function launch(name) {
    await button(page.getByRole('navigation', { name: 'Taskbar' }), 'Start').click();
    const menu = page.getByRole('region', { name: 'Start menu' });
    await button(menu, 'All apps').click();
    await button(menu, name).click();
    return page.getByRole('region', { name: `${name} window`, exact: true });
  }
  let attendance = await launch('Attendance');
  await attendance.getByLabel('Staff passphrase', { exact: true }).fill('classroom');
  await button(attendance, 'Save staff passphrase').click();
  const roster = await launch('Class Roster');
  await roster.getByLabel('Name', { exact: true }).fill('Asha Nayak');
  await roster.getByLabel('Class', { exact: true }).fill('10A');
  await roster.getByLabel('Roll number', { exact: true }).fill('12');
  await button(roster, 'Add student').click();
  attendance = await launch('Attendance');
  await attendance.getByRole('combobox', { name: /Class/ }).selectOption('10A');
  await attendance.getByLabel('Attendance · Asha Nayak').selectOption('late');
  await page.waitForFunction(() => (localStorage.getItem('stillvoice.workspace.v1') ?? '').includes('late'));
  await button(attendance, 'Export CSV').click();
  await button(attendance, 'Start check-in').click();
  const kiosk = await electron.waitForEvent('window', { predicate: window => window.url().includes('attendance-kiosk') });
  await kiosk.getByRole('heading', { name: 'Check in', exact: true }).waitFor();
  await button(attendance, 'End check-in').click();
  const deadline = Date.now() + 8_000;
  let open = true;
  while (Date.now() < deadline) {
    open = electron.windows().some(window => window.url().includes('attendance-kiosk'));
    if (!open) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal(open, false, 'End check-in should close the student window');
  const saved = await page.evaluate(() => localStorage.getItem('stillvoice.workspace.v1'));
  assert.equal(saved.includes('vector'), false);
  assert.equal(saved.includes('classroom'), false);
  const files = await readdir(profile, { recursive: true });
  assert.equal(files.some(file => /\.(png|jpe?g|webp)$/i.test(String(file))), false);
  console.log('PASS Windows attendance register, manual mark, CSV, and separate check-in window');
} finally {
  await electron?.close();
  await rm(profile, { recursive: true, force: true });
}
