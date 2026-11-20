import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';
import { validateWave } from '../desktop/speech.mjs';

const args = process.argv.slice(2);
const positional = args.filter(value => !value.startsWith('--'));
const [writeClip, timerClip, voiceExecutable] = positional;
const wakeClip = args.find(value => value.startsWith('--wake-clip='))?.slice('--wake-clip='.length);
const only = args.find(value => value.startsWith('--only='))?.slice('--only='.length);
const executable = only === 'study' ? positional[0] : voiceExecutable;
const checkAutoSubmit = args.includes('--check-auto-submit');
assert.ok(only === 'study' || writeClip && timerClip, 'Pass 16 kHz mono WAV fixtures, or use --only=study for Study Bridge desktop acceptance');
const project = resolve(fileURLToPath(new URL('../', import.meta.url)));
const port = process.env.STILLVOICE_VOICE_TEST_PORT ?? '42914';
const ozone = process.env.STILLVOICE_TEST_OZONE;

async function studyAcceptance() {
  const profile = await mkdtemp(join(tmpdir(), 'stillvoice-study-'));
  let desktop;
  try {
    desktop = await _electron.launch({
      executablePath: executable ? resolve(executable) : undefined,
      args: [...(executable ? [] : [project]), '--mode=dev', `--user-data-dir=${profile}`],
      cwd: project, timeout: 28_000,
      env: { ...process.env, STILLVOICE_PORT: port, STILLVOICE_LAN: '0' },
    });
    const page = await desktop.firstWindow();
    const button = (scope, name) => scope.getByRole('button', { name, exact: true });
    await button(page, 'Skip check-in').click({ timeout: 18_000 });
    await button(page.getByRole('navigation', { name: 'Taskbar' }), 'Start').click();
    const menu = page.getByRole('region', { name: 'Start menu' });
    await button(menu, 'All apps').click();
    await button(menu, 'Connect').click();
    const panel = page.getByRole('region', { name: 'Connect window', exact: true });
    await panel.getByText('Telegram · phone text and voice', { exact: true }).waitFor();
    const initial = await page.evaluate(() => stillvoiceDesktop.studyConfigure('status'));
    assert.equal(initial.telegramConfigured, false);
    assert.equal(initial.providerEnabled, false);
    const enabled = await page.evaluate(() => stillvoiceDesktop.studyAvailable());
    assert.equal(enabled, true);

    await desktop.evaluate(({ BrowserWindow }) => {
      const owner = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('http:'));
      return owner.webContents.executeJavaScript(`(() => {
        const iframe = document.createElement('iframe');
        iframe.src = 'about:blank';
        document.body.appendChild(iframe);
        const result = typeof iframe.contentWindow.stillvoiceDesktop;
        iframe.remove();
        return result;
      })()`);
    }).then(type => assert.equal(type, 'undefined'));

    const saved = () => page.evaluate(() => {
      const { drafts, tasks, focus } = JSON.parse(localStorage.getItem('stillvoice.workspace.v1') || '{}');
      return { drafts, tasks, focus };
    });
    const baseline = await saved();
    await button(panel, 'Use example request').click();
    await button(panel, 'Preview request').click();
    const approve = button(panel, 'Confirm Study action');
    await approve.waitFor();
    assert.deepEqual(await saved(), baseline);
    await desktop.evaluate(({ powerMonitor }) => { powerMonitor.emit('lock-screen'); });
    await approve.waitFor({ state: 'hidden' });
    assert.deepEqual(await saved(), baseline);
    assert.equal(await page.evaluate(() => stillvoiceDesktop.studyAvailable()), false);
    assert.equal(await page.evaluate(() => stillvoiceDesktop.studyUsb('status')), null);
    await desktop.evaluate(({ powerMonitor }) => { powerMonitor.emit('unlock-screen'); });
    await button(panel, 'Preview request').click();
    await approve.click();
    await page.getByRole('region', { name: 'Focus window', exact: true }).waitFor();
    const capture = await saved();
    assert.equal(capture.focus.durationMs, 600_000);
    assert.equal(capture.focus.status, 'running');
    assert.equal(capture.tasks.at(-1).draftId, capture.drafts.at(-1).id);
    assert.equal(capture.drafts.at(-1).body, 'Compare how fast water evaporates in shade and sunlight.');
    console.log('PASS Windows Electron Study Bridge: local capture, lock invalidation, linked note/task, ten-minute focus, and iframe IPC isolation.');
  } finally {
    if (desktop) await desktop.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  }
}

async function startFromQuickSettings(page) {
  await page.getByRole('button', { name: 'Voice command', exact: true }).click();
}

async function verifyAutoSubmit(page) {
  if (!checkAutoSubmit) return;
  const timings = await page.evaluate(() => {
    const states = globalThis.voiceTestStates;
    const listening = states.find(entry => entry.state.status?.startsWith('Listening on this device.'));
    const processing = states.find(entry => entry.state.status?.startsWith('Recognizing the command'));
    return { listening: listening?.ms, processing: processing?.ms };
  });
  const captureMs = timings.processing - timings.listening;
  assert.ok(captureMs > 0 && captureMs < 4600, 'Expected automatic submit before the fixed timeout. ' + JSON.stringify(timings));
  console.log('PASS automatically submitted the command after ' + captureMs + ' ms of listening');
}

async function command(clip, appName, verify, activate = startFromQuickSettings) {
  const profile = await mkdtemp(join(tmpdir(), 'stillvoice-voice-'));
  let desktop;
  try {
    desktop = await _electron.launch({
      executablePath: executable ? resolve(executable) : undefined,
      args: [
        ...(executable ? [] : [project]),
        '--mode=dev', '--user-data-dir=' + profile,
        ...(ozone ? ['--ozone-platform=' + ozone] : []),
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        '--use-file-for-fake-audio-capture=' + resolve(clip) + '%noloop',
      ],
      cwd: project, timeout: 28_000,
      env: { ...process.env, STILLVOICE_PORT: port, STILLVOICE_LAN: '0' },
    });
    const page = await desktop.firstWindow();
    await page.getByRole('button', { name: 'Skip check-in', exact: true }).click({ timeout: 12_000 });
    await page.getByRole('navigation', { name: 'Taskbar', exact: true })
      .getByRole('button', { name: 'Quick settings', exact: true }).click();
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
    await page.bringToFront();
    await page.waitForFunction(() => document.hasFocus() && !document.hidden);
    await page.evaluate(() => {
      const state = () => ({
        visible: !document.hidden, focused: document.hasFocus(),
        status: document.querySelector('.voice-command-controls [role="status"]')?.textContent.trim() ?? null,
      });
      const record = () => {
        const next = state();
        const previous = globalThis.voiceTestStates.at(-1)?.state;
        if (JSON.stringify(next) === JSON.stringify(previous)) return;
        globalThis.voiceTestStates.push({ ms: Math.round(performance.now()), state: next });
        if (globalThis.voiceTestStates.length > 24) globalThis.voiceTestStates.shift();
      };
      globalThis.voiceTestStates = [];
      new MutationObserver(record).observe(document.body, { childList: true, subtree: true, characterData: true });
      for (const event of ['blur', 'focus', 'visibilitychange']) globalThis.addEventListener(event, record);
      record();
    });
    try {
      await activate(page);
      await page.getByRole('button', { name: 'Send voice command', exact: true }).waitFor({ timeout: 54_000 });
      await page.getByRole('region', { name: appName + ' window', exact: true }).waitFor({ timeout: 23_000 });
    } catch (error) {
      const states = await page.evaluate(() => ({
        panel: globalThis.voiceTestStates, tracks: globalThis.voiceTrackEvents,
      })).catch(() => []);
      const focused = await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFocused()).catch(() => false);
      throw new Error(appName + ' did not open from its voice fixture. Focused=' + focused + '. ' + JSON.stringify(states), { cause: error });
    }
    await verify(page);
    assert.equal(await page.evaluate(() => stillvoiceDesktop.overlayActive()), false);
    console.log('PASS active dev workspace dispatched the voice command for ' + appName);
  } finally {
    if (desktop) await desktop.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  }
}

if (!only || only === 'manual') {
  await command(writeClip, 'Write', async page => {
    await page.getByRole('button', { name: 'Dictate', exact: true }).waitFor();
    await verifyAutoSubmit(page);
  }, async page => {
    await page.evaluate(() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async () => {
        navigator.mediaDevices.getUserMedia = open;
        throw new DOMException('Synthetic permission denial', 'NotAllowedError');
      };
    });
    await startFromQuickSettings(page);
    await page.getByText('Microphone permission was denied.', { exact: true }).waitFor({ timeout: 48_000 });
    console.log('PASS denied microphone released the command session for retry');
    await startFromQuickSettings(page);
  });
  await command(timerClip, 'Focus', async page => {
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('stillvoice.workspace.v1')).focus);
    assert.equal(stored.status, 'running');
    assert.equal(stored.durationMs, 25 * 60_000);
    await verifyAutoSubmit(page);
  });
}

function pcmOf(recording) {
  let offset = 12;
  while (recording.toString('ascii', offset, offset + 4) !== 'data') {
    const size = recording.readUInt32LE(offset + 4);
    offset += 8 + size + size % 2;
  }
  return recording.subarray(offset + 8, offset + 8 + recording.readUInt32LE(offset + 4));
}

function wavFromPcm(...samples) {
  const audio = Buffer.concat(samples);
  const header = Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d0000020010006461746102000000', 'hex');
  header.writeUInt32LE(audio.length + 36, 4);
  header.writeUInt32LE(audio.length, 40);
  return Buffer.concat([header, audio]);
}

function twoHums() {
  const sampleRate = 16000;
  const intro = Buffer.alloc(4.1 * sampleRate * 2);
  for (const start of [2.15, 2.66]) {
    for (let frame = 0; frame < sampleRate * 0.23; frame++) {
      const sample = Math.round(5000 * Math.sin(2 * Math.PI * 176 * frame / sampleRate));
      intro.writeInt16LE(sample, 2 * (Math.round(start * sampleRate) + frame));
    }
  }
  return intro;
}

async function observeMic(page) {
  await page.evaluate(() => {
    globalThis.voiceTestTracks = [];
    globalThis.voiceTrackEvents = [];
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await open(constraints);
      for (const track of stream.getAudioTracks()) {
        const index = globalThis.voiceTestTracks.push(track) - 1;
        const log = event => globalThis.voiceTrackEvents.push({ index, event, ms: Math.round(performance.now()) });
        log('opened');
        track.addEventListener('ended', () => log('ended'), { once: true });
      }
      return stream;
    };
  });
}

async function assertMicReleased(page) {
  const states = await page.evaluate(() => globalThis.voiceTestTracks.map(track => track.readyState));
  assert.ok(states.length > 0 && states.every(state => state === 'ended'));
}

if (only === 'study') await studyAcceptance();
const generated = only === 'study' ? null : await mkdtemp(join(tmpdir(), 'stillvoice-vocal-audio-'));
if (generated) {
try {
  const write = pcmOf(validateWave(await readFile(writeClip)));
  const clip = join(generated, 'double-hum-and-command.wav');
  await writeFile(clip, wavFromPcm(twoHums(), write));
  if (!only || only === 'vocal') {
    await command(clip, 'Write', async page => {
      await assertMicReleased(page);
      console.log('PASS calibrated vocal activation opened a command window and released its microphone');
    }, async page => {
      await observeMic(page);
      await page.getByRole('button', { name: 'Calibrate vocal activation', exact: true }).click();
      try {
        await page.getByText('Calibration saved for this session. Turn on Vocal activation to try it.', { exact: true })
          .waitFor({ timeout: 16000 });
      } catch (error) {
        const states = await page.evaluate(() => globalThis.voiceTestStates);
        throw new Error('Vocal calibration failed. ' + JSON.stringify(states), { cause: error });
      }
      await assertMicReleased(page);
      await page.getByRole('button', { name: 'Turn on vocal activation', exact: true }).click();
    });
  }
  if (wakeClip && (!only || only === 'wake')) {
    const combined = join(generated, 'wake-phrase-and-command.wav');
    await writeFile(combined, wavFromPcm(pcmOf(validateWave(await readFile(wakeClip))), write));
    await command(combined, 'Write', async page => {
      await assertMicReleased(page);
      console.log('PASS the spoken wake phrase opened one command window and released its microphone');
      await page.getByRole('navigation', { name: 'Taskbar', exact: true })
        .getByRole('button', { name: 'Quick settings', exact: true }).click();
      const listen = page.getByRole('button', { name: 'Listen for Hey StillVoice', exact: true });
      await listen.click();
      await page.getByText(/Listening for “Hey StillVoice”/).waitFor({ timeout: 54_000 });
      await page.evaluate(() => {
        const playback = document.createElement('audio');
        playback.id = 'synthetic-playback';
        Object.defineProperty(playback, 'paused', { value: false });
        document.body.append(playback);
      });
      await page.getByText('Wake phrase listening paused while playback or private input is active.', { exact: true }).waitFor();
      await assertMicReleased(page);
      console.log('PASS playback state disarmed the wake recognizer and released its microphone');
      await page.evaluate(() => document.getElementById('synthetic-playback').remove());
    }, async page => {
      await observeMic(page);
      await page.getByRole('button', { name: 'Listen for Hey StillVoice', exact: true }).click();
    });
  }
} finally {
  await rm(generated, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
}
}
