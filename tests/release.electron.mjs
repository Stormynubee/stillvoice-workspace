import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron } from 'playwright';

const [executable, ...checks] = process.argv.slice(2);
const port = process.env.STILLVOICE_RELEASE_TEST_PORT ?? '42913';
const ozone = process.env.STILLVOICE_TEST_OZONE;
assert.ok(executable, 'Pass the path to the unpacked StillVoice executable');
const source = resolve(executable);
const windows = process.platform === 'win32';
const resources = process.platform === 'darwin' ? join(dirname(source), '..', 'Resources') : join(dirname(source), 'resources');
const asar = createRequire(import.meta.url)('@electron/asar');
const archive = join(resources, 'app.asar');
const { version } = JSON.parse(asar.extractFile(archive, 'package.json'));
const contents = asar.listPackage(archive).map(file => file.replaceAll('\\', '/'));
assert.ok(contents.includes('/desktop/sysbridge.mjs'));
assert.ok(contents.includes('/desktop/study-discord-client.mjs'));
assert.ok(contents.includes('/src/core/workspace.mjs'));
assert.ok(contents.includes('/dist/overlay.html'));
for (const file of [
  '/dist/models/face_landmarker.task',
  '/dist/models/hand_landmarker.task',
  '/dist/models/wasm/vision_wasm_internal.js',
  '/dist/models/wasm/vision_wasm_internal.wasm',
]) assert.ok(contents.includes(file), 'Packaged camera asset missing: ' + file);
assert.ok(!contents.some(file => /\/(?:SysBridge|whisper-cli)\.exe$/i.test(file)));
assert.ok(!contents.some(file => file.startsWith('/node_modules/')));
await access(join(resources, 'study-discord', 'client.cjs'));
await access(join(resources, 'study-discord', 'THIRD-PARTY-NOTICES.txt'));
if (windows) await access(join(resources, 'sysbridge', 'SysBridge.exe'));
else await assert.rejects(access(join(resources, 'sysbridge', 'SysBridge.exe')), { code: 'ENOENT' });
await access(join(resources, 'whisper', windows ? 'whisper-cli.exe' : 'whisper-cli'));
const bundledModel = await stat(join(resources, 'whisper', 'ggml-tiny.en.bin'));
const sourceModel = await stat(new URL('../resources/whisper/ggml-tiny.en.bin', import.meta.url));
assert.ok(bundledModel.size > 0);
assert.equal(bundledModel.size, sourceModel.size);

const profile = await mkdtemp(join(tmpdir(), 'stillvoice-release-smoke-'));
let desktop;
try {
  desktop = await _electron.launch({
    executablePath: source, args: ['--mode=dev', '--user-data-dir=' + profile, ...(ozone ? ['--ozone-platform=' + ozone] : [])], timeout: 15000,
    env: { ...process.env, STILLVOICE_PORT: port, STILLVOICE_LAN: '0',
      STILLVOICE_SYSBRIDGE: join(profile, 'must-not-load.exe') },
  });
  const discord = await desktop.evaluate(async ({ app }) => {
    const { join } = process.getBuiltinModule('node:path');
    const require = process.getBuiltinModule('node:module').createRequire(join(app.getAppPath(), 'package.json'));
    const { createDiscordClient } = require('./desktop/study-discord-client.mjs');
    const { Client, GatewayIntentBits, Partials, version } = require(join(process.resourcesPath, 'study-discord', 'client.cjs'));
    const client = await createDiscordClient();
    try {
      return {
        version,
        packagedClient: client instanceof Client,
        dmOnly: client.options.intents.bitfield === GatewayIntentBits.DirectMessages,
        channelPartial: client.options.partials.length === 1 && client.options.partials[0] === Partials.Channel,
      };
    } finally {
      await client.destroy();
    }
  });
  assert.deepEqual(discord, { version: '14.28.1', packagedClient: true, dmOnly: true, channelPartial: true });
  console.log('PASS packaged Discord runtime loads without signing in');
  const workspace = await desktop.firstWindow();
  try {
    await workspace.getByRole('button', { name: 'Skip check-in', exact: true }).click({ timeout: 12000 });
  } catch (error) {
    const boot = await workspace.evaluate(() => ({
      visibility: document.visibilityState, ready: document.readyState,
      screen: document.querySelector('#startup')?.className,
      status: document.querySelector('#boot-status')?.textContent,
    })).catch(() => null);
    const window = await desktop.evaluate(({ BrowserWindow }) => {
      const [first] = BrowserWindow.getAllWindows();
      return { visible: first?.isVisible(), focused: first?.isFocused() };
    }).catch(() => null);
    throw new Error('Packaged boot did not reach check-in controls. ' + JSON.stringify({ boot, window }), { cause: error });
  }
  await workspace.getByRole('navigation', { name: 'Taskbar', exact: true }).waitFor();
  assert.equal(workspace.url(), 'http://127.0.0.1:' + port + '/');
  assert.equal(await workspace.evaluate(() => stillvoiceDesktop.overlayActive()), false);
  assert.equal(await workspace.evaluate(() => stillvoiceDesktop.speechAvailable()), true);
  const models = await workspace.evaluate(async () => {
    const root = new URL('models/', document.baseURI);
    const files = ['face_landmarker.task', 'hand_landmarker.task', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm'];
    const results = [];
    for (const file of files) {
      const url = new URL(file, root);
      const response = await fetch(url);
      results.push({ file, origin: url.origin, ok: response.ok, bytes: response.ok ? (await response.arrayBuffer()).byteLength : 0 });
    }
    return { page: location.origin, results };
  });
  assert.equal(models.page, 'http://127.0.0.1:' + port);
  for (const item of models.results) {
    assert.equal(item.origin, models.page, item.file);
    assert.equal(item.ok, true, item.file);
    assert.ok(item.bytes > 1000, item.file);
  }
  console.log('PASS packaged camera models resolve from the local workspace origin');

  const actual = await desktop.evaluate(({ app, BrowserWindow }) => ({
    packaged: app.isPackaged, version: app.getVersion(), profile: app.getPath('userData'),
    resources: process.resourcesPath, windows: BrowserWindow.getAllWindows().length,
    full: BrowserWindow.getAllWindows()[0].isFullScreen(),
  }));
  assert.deepEqual(actual, { packaged: true, version, profile, resources, windows: 1, full: false });
  console.log('PASS packaged v' + version + ' dev window, storage origin and host-native engine layout');

  const dictationClip = checks.find(flag => flag.startsWith('--dictation-clip='))?.slice('--dictation-clip='.length);
  if (dictationClip) {
    const pcm = [...await readFile(dictationClip)];
    const result = await workspace.evaluate(bytes => stillvoiceDesktop.transcribe(Uint8Array.from(bytes).buffer), pcm);
    assert.match(result.text, /open\s+(?:write|right)\b/i);
    console.log('PASS packaged offline Whisper transcribed the English fixture');
  }

  if (checks.includes('--posix-terminal')) {
    const button = (scope, name) => scope.getByRole('button', { name, exact: true });
    const taskbar = workspace.getByRole('navigation', { name: 'Taskbar', exact: true });
    await button(taskbar, 'Start').click();
    const menu = workspace.getByRole('region', { name: 'Start menu', exact: true });
    await button(menu, 'All apps').click();
    await button(menu, 'Terminal').click();
    const term = workspace.getByRole('region', { name: 'Terminal window', exact: true });
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
    await workspace.bringToFront();
    try {
      await button(term, 'Start shell').click();
      await term.getByText('Local shell ready.', { exact: true }).waitFor({ timeout: 15000 });
    } catch (error) {
      const status = await term.locator('.terminal-strip').textContent().catch(() => '');
      const focused = await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused());
      throw new Error('Packaged Terminal failed. Focused=' + focused + '. ' + status, { cause: error });
    }
    await workspace.keyboard.type("printf '%s\\n' 'STILLVOICE_POSIX_PTY_OK'");
    await workspace.keyboard.press('Enter');
    await workspace.waitForFunction(() => Array.from(document.querySelectorAll('.xterm-rows > div'))
      .some(row => row.textContent.trim() === 'STILLVOICE_POSIX_PTY_OK'));
    await button(term, 'Close session').click();
    await term.getByText('Local shell closed.', { exact: true }).waitFor();
    await button(term, 'Return to workspace').click();
    console.log('PASS packaged POSIX Terminal started, echoed output and closed');
  }

  if (checks.includes('--study')) {
    const button = (scope, name) => scope.getByRole('button', { name, exact: true });
    const appWindow = name => workspace.getByRole('region', { name: name + ' window', exact: true });
    const launch = async name => {
      await button(workspace.getByRole('navigation', { name: 'Taskbar', exact: true }), 'Start').click();
      const start = workspace.getByRole('region', { name: 'Start menu', exact: true });
      await button(start, 'All apps').click();
      await button(start, name).click();
      return appWindow(name);
    };
    const journal = await launch('Journal');
    await journal.getByRole('textbox', { name: 'New subject', exact: true }).fill('Packaged study');
    await button(journal, 'Add subject').click();
    await journal.getByText('Subject created.', { exact: true }).waitFor();
    const reader = await launch('Reader');
    const text = 'This reading stays on the computer.';
    await reader.locator('input[type=file]').setInputFiles({
      name: 'packaged-reading.md', mimeType: 'text/markdown', buffer: Buffer.from(text),
    });
    await button(reader, 'Save a passage').click();
    await reader.getByLabel('Excerpt', { exact: true }).fill(text);
    await reader.getByLabel('Note title', { exact: true }).fill('Packaged note');
    await button(reader, 'Save note').click();
    const write = appWindow('Write');
    await write.getByText('Note saved.', { exact: true }).waitFor();
    assert.equal(await write.getByRole('textbox', { name: 'Draft', exact: true }).inputValue(), text);
    await button(write, 'Open source').click();
    await reader.getByText(text, { exact: true }).waitFor();
    console.log('PASS packaged Journal, local Reader import, cited note and return to source');

    if (checks.includes('--recovery')) {
      const saved = await launch('Journal');
      const backupPath = join(profile, 'packaged-study.stillvoice.json');
      await desktop.evaluate(({ BrowserWindow }, file) => {
        globalThis.studyDownload = new Promise(resolve => {
          BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => {
            item.setSavePath(file);
            item.once('done', (_done, state) => resolve(state));
          });
          setTimeout(() => resolve('timed out'), 10_000).unref();
        });
      }, backupPath);
      await button(saved, 'Export subject backup').click();
      assert.equal(await desktop.evaluate(() => globalThis.studyDownload), 'completed');
      const settings = await launch('Settings');
      const recovery = settings.getByRole('region', { name: 'Backup and recovery', exact: true });
      await recovery.locator('input[type=file]').setInputFiles(backupPath);
      await button(recovery, 'Restore as a separate profile').click();
      await button(recovery, 'Open recovery profile · Packaged study').click();
      await workspace.waitForURL(/\?recovery=[a-f0-9]{64}$/);
      await button(workspace, 'Skip check-in').click();
      await button(saved, 'Open Packaged note').click();
      assert.equal(await write.getByRole('textbox', { name: 'Draft', exact: true }).inputValue(), text);
      await button(write, 'Open source').click();
      await reader.getByText(text, { exact: true }).waitFor();
      await launch('Settings');
      await button(recovery, 'Open original workspace').click();
      await workspace.waitForURL('http://127.0.0.1:' + port + '/');
      await button(workspace, 'Skip check-in').click();
      assert.equal(await workspace.evaluate(() => JSON.parse(localStorage.getItem('stillvoice.workspace.v1')).drafts
        .some(draft => draft.title === 'Packaged note')), true);
      console.log('PASS packaged subject backup, verified recovery profile, and return to original profile');
    }
  }

  if (checks.includes('--private-check-in')) {
    assert.equal(contents.some(file => file.includes('lab-pulse')), false);
    const offered = await workspace.evaluate(() => stillvoiceDesktop.privateCheckInAvailable());
    const qualified = process.platform === 'win32' && process.arch === 'x64';
    assert.equal(offered, qualified);
    if (qualified) {
      const button = (scope, name) => scope.getByRole('button', { name, exact: true });
      const taskbar = workspace.getByRole('navigation', { name: 'Taskbar', exact: true });
      await button(taskbar, 'Start').click();
      const menu = workspace.getByRole('region', { name: 'Start menu', exact: true });
      await button(menu, 'All apps').click();
      await button(menu, 'Focus').click();
      const focus = workspace.getByRole('region', { name: 'Focus window', exact: true });
      await button(focus, 'Check in now').click();
      await focus.getByRole('heading', { name: 'Private check-in', exact: true }).waitFor();
      await desktop.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].webContents.send('stillvoice:voice:suspended');
      });
      await focus.getByRole('heading', { name: 'Private check-in', exact: true }).waitFor({ state: 'hidden' });
      await button(focus, 'Check in now').click();
      await focus.getByRole('heading', { name: 'Private check-in', exact: true }).waitFor();
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].blur());
      await focus.getByRole('heading', { name: 'Private check-in', exact: true }).waitFor({ state: 'hidden' });
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
      await focus.getByRole('heading', { name: 'Private check-in', exact: true }).waitFor({ state: 'hidden' });
      assert.equal(await workspace.evaluate(() => JSON.stringify(localStorage).includes('self_report')), false);
    }
    console.log('PASS private check-in capability, framed access, and suspend wiring for this platform');
  }
} finally {
  if (desktop) await desktop.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
}
