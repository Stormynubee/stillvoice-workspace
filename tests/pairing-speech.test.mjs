import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSpeechService, validateWave } from '../desktop/speech.mjs';

function wav() {
  const bytes = Buffer.alloc(52);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(8, 40);
  return bytes;
}

test('accepts only complete, bounded 16 kHz mono PCM WAV input', () => {
  const sample = wav();
  const array = sample.buffer.slice(sample.byteOffset, sample.byteOffset + sample.byteLength);
  assert.deepEqual(validateWave(array), sample);
  assert.throws(() => validateWave(new ArrayBuffer(1_048_577)), /shorter/i);
  assert.throws(() => validateWave(new ArrayBuffer(52)), /WAV/i);
  const stereo = wav();
  stereo.writeUInt16LE(2, 22);
  assert.throws(() => validateWave(stereo), /mono/i);
  const incomplete = wav();
  incomplete.writeUInt32LE(10, 40);
  assert.throws(() => validateWave(incomplete), /WAV/i);
});

async function testDirectory(t) {
  const base = await mkdtemp(join(tmpdir(), 'stillvoice-speech-test-'));
  t.after(() => rmdir(base));
  return base;
}

test('reports missing speech assets before attempting to create a process', async (t) => {
  const tempRoot = await testDirectory(t);
  const launch = () => assert.fail('must not start an unconfigured executable');
  const speech = createSpeechService({ resourceDir: tempRoot, tempRoot, launch });
  assert.equal(speech.available(), false);
  await assert.rejects(speech.transcribe(wav()), /missing/i);
  assert.deepEqual(await readdir(tempRoot), []);
});

test('uses private temporary files, returns normalized text, and cleans up after success', async (t) => {
  const tempRoot = await testDirectory(t);
  const speech = createSpeechService({
    resourceDir: tempRoot,
    tempRoot,
    installed: () => true,
    async launch(executable, args, settings) {
      assert.ok(executable.endsWith(process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'));
      assert.equal(settings.windowsHide, true);
      assert.equal(settings.shell, false);
      assert.ok(settings.timeout <= 30_000);
      const inputPath = args[args.indexOf('-f') + 1];
      const outputBase = args[args.indexOf('-of') + 1];
      assert.deepEqual(await readFile(inputPath), wav());
      await writeFile(outputBase + '.txt', '   Grade 12\n study session  \n');
    },
  });
  assert.deepEqual(await speech.transcribe(wav()), { text: 'Grade 12 study session' });
  assert.deepEqual(await readdir(tempRoot), []);
});

test('rejects overlapping work, returns a concise timeout, and still cleans both files', async (t) => {
  const tempRoot = await testDirectory(t);
  let mayFinish;
  let started;
  const startedLaunch = new Promise((resolve) => { started = resolve; });
  const speech = createSpeechService({
    resourceDir: tempRoot,
    tempRoot,
    installed: () => true,
    async launch(_executable, args) {
      await writeFile(args[args.indexOf('-of') + 1] + '.txt', 'partial');
      await new Promise((resolve) => {
        mayFinish = resolve;
        started();
      });
      throw Object.assign(new Error('Engine killed'), { killed: true });
    },
  });
  const outcome = assert.rejects(speech.transcribe(wav()), /too long/i);
  await startedLaunch;
  await assert.rejects(speech.transcribe(wav()), /already/i);
  mayFinish();
  await outcome;
  assert.deepEqual(await readdir(tempRoot), []);
});

test('closing the workspace cancels the local process and waits for temporary-file cleanup', async (t) => {
  const tempRoot = await testDirectory(t);
  let started;
  const startedLaunch = new Promise((resolve) => { started = resolve; });
  const speech = createSpeechService({
    resourceDir: tempRoot,
    tempRoot,
    installed: () => true,
    async launch(_executable, args, { signal }) {
      await writeFile(args[args.indexOf('-of') + 1] + '.txt', 'unfinished');
      await new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true });
        started();
      });
    },
  });
  assert.equal(speech.cancel(), null);
  const outcome = assert.rejects(speech.transcribe(wav()), /cancelled/i);
  await startedLaunch;
  await speech.cancel();
  await outcome;
  assert.deepEqual(await readdir(tempRoot), []);
});
