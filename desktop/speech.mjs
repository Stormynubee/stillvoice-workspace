import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { DISCORD_SPEECH_MODEL, discordSpeechModelPath } from './study-voice-model.mjs';

const MAX_WAV_BYTES = 1024 * 1024;
const PCM_FORMAT = 1;
const SAMPLE_RATE = 16_000;
const MAX_RUNNING_MS = 28_000;
const cli = promisify(execFile);
const setUpMessage = 'Offline dictation files are missing. Use a StillVoice build that includes the speech engine and model.';
const invalidWave = 'Offline dictation needs a complete 16 kHz mono PCM WAV recording.';

export function validateWave(value) {
  const buffer = ArrayBuffer.isView(value)
    ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
    : value instanceof ArrayBuffer ? Buffer.from(value) : null;
  if (!buffer) throw new Error(invalidWave);
  if (buffer.length > MAX_WAV_BYTES) throw new Error('This recording is too large. Try a shorter voice clip.');
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.readUInt32LE(4) !== buffer.length - 8 || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(invalidWave);
  }
  let hasFormat = false;
  let hasAudio = false;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const kind = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > buffer.length) throw new Error(invalidWave);
    if (kind === 'fmt ') {
      if (hasFormat || size < 16 ||
          buffer.readUInt16LE(start) !== PCM_FORMAT || buffer.readUInt16LE(start + 2) !== 1 ||
          buffer.readUInt32LE(start + 4) !== SAMPLE_RATE || buffer.readUInt32LE(start + 8) !== SAMPLE_RATE * 2 ||
          buffer.readUInt16LE(start + 12) !== 2 || buffer.readUInt16LE(start + 14) !== 16) {
        throw new Error(invalidWave);
      }
      hasFormat = true;
    }
    if (kind === 'data') {
      if (!hasFormat || hasAudio || size < 2 || size % 2 !== 0) throw new Error(invalidWave);
      hasAudio = true;
    }
    offset = next;
  }
  if (!hasFormat || !hasAudio || offset !== buffer.length) throw new Error(invalidWave);
  return Buffer.from(buffer);
}

function isFile(path, expectedBytes) {
  try {
    const details = statSync(path);
    return details.isFile() && (expectedBytes === undefined ? details.size > 0 : details.size === expectedBytes);
  } catch {
    return false;
  }
}

async function removeRecordingInput(path) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await unlink(path);
      return;
    } catch (error) {
      if (error.code !== 'EPERM' && error.code !== 'EBUSY') return;
      await delay(40);
    }
  }
}

export function speechResources({ packaged, appPath, resourcesPath, platform = process.platform, arch = process.arch }) {
  if (packaged) return join(resourcesPath, 'whisper');
  return platform === 'win32' ? join(appPath, 'resources', 'whisper')
    : join(appPath, 'out', 'portable-speech', platform + '-' + arch, 'whisper');
}

export function createSpeechService({ resourceDir, platform = process.platform, tempRoot = tmpdir(), launch = cli, installed = isFile } = {}) {
  const executable = join(resourceDir, platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli');
  const defaultModel = join(resourceDir, 'ggml-tiny.en.bin');
  const enhancedModel = discordSpeechModelPath();
  let job = null;
  const modelFor = profile => profile === 'discord' && installed(enhancedModel, DISCORD_SPEECH_MODEL.bytes) ? enhancedModel : defaultModel;
  const available = profile => installed(executable) && (modelFor(profile) === enhancedModel || installed(defaultModel));

  async function convert(audio, signal, model, profile) {
    const directory = await mkdtemp(join(tempRoot, 'stillvoice-dictation-')).catch(() => {
      throw new Error('Offline dictation could not create a temporary recording. Check that the PC has free space.');
    });
    const input = join(directory, 'input.wav');
    const output = join(directory, 'result');
    const transcript = output + '.txt';
    try {
      await writeFile(input, audio, { flag: 'wx', mode: 0o600, signal });
      await launch(executable, [
        '-m', model, '-f', input, '-of', output, '-otxt', '-nt', '-np', '-l', 'en',
        '-t', String(Math.min(4, availableParallelism())),
      ], {
        cwd: resourceDir,
        timeout: MAX_RUNNING_MS,
        maxBuffer: 512 * 1024,
        killSignal: 'SIGKILL',
        windowsHide: true,
        shell: false,
        signal,
      });
      const text = (await readFile(transcript, 'utf8')).trim().replace(/\s+/g, ' ');
      return { text };
    } catch (error) {
      if (signal.aborted) throw new Error('Offline dictation was cancelled.');
      if (error.killed || error.code === 'ETIMEDOUT') {
        throw new Error('Offline dictation took too long. Try speaking a shorter phrase.');
      }
      if (error.code === 'ENOENT' && !available(profile)) throw new Error(setUpMessage);
      throw new Error('The offline speech engine could not transcribe this recording. Try a new, short voice clip.');
    } finally {
      await Promise.all([removeRecordingInput(input), removeRecordingInput(transcript)]);
      await rmdir(directory).catch(() => {});
    }
  }

  async function transcribe(value, { signal, profile } = {}) {
    if (job) throw new Error('Offline dictation is already processing a recording.');
    const model = modelFor(profile);
    if (!installed(executable) || (model === defaultModel && !installed(model))) throw new Error(setUpMessage);
    const audio = validateWave(value);
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
    combined.throwIfAborted();
    const promise = convert(audio, combined, model, profile);
    job = { controller, promise };
    try {
      return await promise;
    } finally {
      job = null;
    }
  }

  return {
    available,
    discordSpeechEnhanced: () => modelFor('discord') === enhancedModel,
    transcribe,
    cancel() {
      if (!job) return null;
      job.controller.abort();
      return job.promise.catch(() => {});
    },
  };
}
