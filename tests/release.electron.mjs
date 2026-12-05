import assert from 'node:assert/strict';
import { access, mkdtemp, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron } from 'playwright';

const [executable] = process.argv.slice(2);
assert.ok(executable, 'Pass the path to the unpacked v0.7.0 StillVoiceWorkspace.exe');
const source = resolve(executable);
const resources = join(dirname(source), 'resources');
const asar = createRequire(import.meta.url)('@electron/asar');
const contents = asar.listPackage(join(resources, 'app.asar')).map(file => file.replaceAll('\\', '/'));
assert.ok(contents.includes('/desktop/sysbridge.mjs'));
assert.ok(contents.includes('/src/core/workspace.mjs'));
assert.ok(contents.includes('/dist/overlay.html'));
assert.ok(!contents.some(file => /\/(?:SysBridge|whisper-cli)\.exe$/i.test(file)));
await access(join(resources, 'sysbridge', 'SysBridge.exe'));
await access(join(resources, 'whisper', 'whisper-cli.exe'));
const bundledModel = await stat(join(resources, 'whisper', 'ggml-tiny.en.bin'));
const sourceModel = await stat(new URL('../resources/whisper/ggml-tiny.en.bin', import.meta.url));
assert.ok(bundledModel.size > 0);
assert.equal(bundledModel.size, sourceModel.size);

const profile = await mkdtemp(join(tmpdir(), 'stillvoice-release-smoke-'));
let desktop;
try {
  desktop = await _electron.launch({
    executablePath: source, args: ['--mode=dev', '--user-data-dir=' + profile], timeout: 15000,
    env: { ...process.env, STILLVOICE_PORT: '42913', STILLVOICE_LAN: '0',
      STILLVOICE_SYSBRIDGE: join(profile, 'must-not-load.exe') },
  });
  const workspace = await desktop.firstWindow();
  await workspace.getByRole('button', { name: 'Skip check-in', exact: true }).click({ timeout: 12000 });
  await workspace.getByRole('navigation', { name: 'Taskbar', exact: true }).waitFor();
  assert.equal(workspace.url(), 'http://127.0.0.1:42913/');
  assert.equal(await workspace.evaluate(() => stillvoiceDesktop.overlayActive()), false);
  assert.equal(await workspace.evaluate(() => stillvoiceDesktop.speechAvailable()), true);

  const actual = await desktop.evaluate(({ app, BrowserWindow }) => ({
    packaged: app.isPackaged, version: app.getVersion(), profile: app.getPath('userData'),
    resources: process.resourcesPath, windows: BrowserWindow.getAllWindows().length,
    full: BrowserWindow.getAllWindows()[0].isFullScreen(),
  }));
  assert.deepEqual(actual, { packaged: true, version: '0.7.0', profile, resources, windows: 1, full: false });
  console.log('PASS packaged v0.7.0 dev window, storage origin, Whisper and external SysBridge layout');
} finally {
  if (desktop) await desktop.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
}
