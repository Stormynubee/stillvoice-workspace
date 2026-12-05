import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';

const project = resolve(fileURLToPath(new URL('../', import.meta.url)));
const fixture = process.argv[2];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run(mode, testBody, binary) {
  const profile = await mkdtemp(join(tmpdir(), 'stillvoice-gate2-'));
  let desktop;
  try {
    desktop = await _electron.launch({
      args: [project, '--mode=' + mode, '--user-data-dir=' + profile,
        ...(binary ? ['--demo-sid=S-1-5-21-11-22-33-1001'] : [])],
      cwd: project, timeout: 15000,
      env: { ...process.env, STILLVOICE_LAN: '0', STILLVOICE_PORT: '42913',
        STILLVOICE_SYSBRIDGE: binary ?? join(profile, 'never-run.exe') },
    });
    const profiles = await desktop.evaluate(({ app }) => app.getPath('userData'));
    assert.equal(profiles.toLowerCase(), profile.toLowerCase());
    const deadline = Date.now() + 12000;
    let workspace;
    while (!workspace && Date.now() < deadline) {
      workspace = desktop.windows().find(win => win.url() === 'http://127.0.0.1:42913/');
      if (!workspace) await delay(100);
    }
    assert.ok(workspace, 'workspace started at its normal origin');
    await workspace.getByRole('button', { name: 'Skip check-in', exact: true }).click({ timeout: 12000 });
    await workspace.locator('#startup').waitFor({ state: 'detached', timeout: 12000 });
    await testBody(desktop, workspace);
  } finally {
    if (desktop) await desktop.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  }
}

async function framed(testName, mode) {
  await run(mode, async (desktop, workspace) => {
    await workspace.getByRole('navigation', { name: 'Taskbar' }).waitFor({ timeout: 6000 });
    assert.equal(await workspace.evaluate(() => globalThis.stillvoiceDesktop.overlayActive()), false);
    const windows = await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(win => ({
      full: win.isFullScreen(), top: win.isAlwaysOnTop(), visible: win.isVisible(),
      partitionReady: Boolean(win.webContents.session.getStoragePath()),
    })));
    assert.deepEqual(windows, [{ full: false, top: false, visible: true, partitionReady: true }]);
    console.log('PASS ' + testName);
  });
}

await framed('explicit dev starts the existing workspace with no active overlay', 'dev');
await framed('overlay without demo identity falls back to one framed workspace', 'overlay');

if (fixture) await run('overlay', async (desktop, workspace) => {
  const forSurface = name => desktop.windows().find(page => page.url().endsWith('/overlay.html#' + name));
  const dock = forSurface('dock');
  const panel = forSurface('panel');
  assert.ok(dock && panel);
  const windows = await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(win => ({
    url: win.webContents.getURL(), top: win.isAlwaysOnTop(), focusable: win.isFocusable(), height: win.getBounds().height,
  })));
  assert.ok(windows.some(win => win.url.endsWith('#dock') && win.top && !win.focusable && win.height === 60), JSON.stringify(windows));
  assert.ok(windows.some(win => win.url === 'http://127.0.0.1:42913/' && !win.top), JSON.stringify(windows));
  await workspace.getByRole('navigation', { name: 'Taskbar' }).waitFor({ state: 'detached' });

  await dock.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 6000 });
  await panel.getByRole('heading', { name: 'Workspace apps' }).waitFor();
  await panel.getByRole('button', { name: 'Notepad', exact: true }).click();
  await panel.getByRole('button', { name: 'Demo native window', exact: true }).click();
  await panel.getByRole('button', { name: 'Return to StillVoice', exact: true }).click();
  await dock.getByRole('button', { name: 'Quick settings', exact: true }).click();
  const brightness = panel.getByRole('slider', { name: /Brightness/ });
  await brightness.focus();
  await brightness.press('Home');
  await workspace.locator('.brightness-layer').waitFor();
  await panel.getByRole('button', { name: 'Switch to Windows', exact: true }).click();
  assert.equal(await workspace.evaluate(() => globalThis.stillvoiceDesktop.overlayActive()), true);
  await workspace.getByRole('navigation', { name: 'Taskbar' }).waitFor({ timeout: 7500 });
  assert.equal(await workspace.evaluate(() => globalThis.stillvoiceDesktop.overlayActive()), false);
  assert.ok(!forSurface('dock') && !forSurface('panel'));
  console.log('PASS Electron dock split, Start, switcher, lock, brightness, resident disconnect and crash fallback (Win32 mutations simulated)');
}, fixture);
