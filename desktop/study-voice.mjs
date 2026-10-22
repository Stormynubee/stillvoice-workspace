import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';

export const STUDY_VOICE_MAX_BYTES = 512 * 1024;
export const STUDY_VOICE_MAX_SECONDS = 15;
const SAMPLE_RATE = 16000;
const MAX_PCM_BYTES = STUDY_VOICE_MAX_SECONDS * SAMPLE_RATE * 2;
const MAX_STDERR_BYTES = 8 * 1024;
const DECODE_TIMEOUT_MS = 5000;

function isOggOpus(bytes) {
  if (bytes.length < 47 || bytes.toString('latin1', 0, 4) !== 'OggS'
    || bytes[4] !== 0 || bytes[5] !== 2 || !bytes[26]) return false;
  const packet = 27 + bytes[26];
  return bytes[27] >= 19 && bytes[27] < 255
    && packet + bytes[27] <= bytes.length
    && bytes.toString('latin1', packet, packet + 8) === 'OpusHead';
}

const isLocalAbsolute = path => typeof path === 'string' && isAbsolute(path)
  && (process.platform !== 'win32' || /^[a-z]:[/\\]/i.test(path));

function abortError() {
  return new DOMException('Voice decoding canceled.', 'AbortError');
}

function wavFromPcm(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm], header.length + pcm.length);
}

/** Decode in memory. `executable` is an absolute, trusted path supplied by Electron main. */
export async function decodeStudyVoice(buffer, { executable, signal } = {}) {
  if (signal?.aborted) throw abortError();
  if (!Buffer.isBuffer(buffer) || buffer.length > STUDY_VOICE_MAX_BYTES) {
    throw new Error('Voice input must be a buffer no larger than 512 KiB.');
  }
  if (!isOggOpus(buffer)) throw new Error('Voice input must be Ogg Opus.');
  if (!isLocalAbsolute(executable)) {
    throw new Error('A trusted absolute FFmpeg executable path is required.');
  }
  const file = await realpath(executable).catch(() => null);
  if (!isLocalAbsolute(file) || !(await stat(file).catch(() => null))?.isFile()) {
    throw new Error('The configured FFmpeg executable is unavailable.');
  }
  if (signal?.aborted) throw abortError();

  const args = [
    '-hide_banner', '-nostdin', '-loglevel', 'error', '-xerror',
    '-protocol_whitelist', 'pipe', '-f', 'ogg', '-c:a', 'opus', '-threads', '1', '-i', 'pipe:0',
    // Decode just beyond the cap so over-duration input is rejected, never silently trimmed.
    '-map', '0:a:0', '-t', String(STUDY_VOICE_MAX_SECONDS + 0.1),
    '-ac', '1', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1',
  ];
  return new Promise((resolve, reject) => {
    const invalid = () => new Error('Could not decode this Ogg Opus voice clip.');
    let child;
    try {
      child = spawn(file, args, {
        cwd: dirname(file), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
      });
    } catch {
      reject(invalid());
      return;
    }

    const chunks = [];
    let size = 0;
    let stderrSize = 0;
    let failure;
    const fail = error => {
      if (failure) return;
      failure = error;
      child.kill();
    };
    const abort = () => fail(abortError());
    const timer = setTimeout(() => fail(new Error('Voice decoding timed out.')), DECODE_TIMEOUT_MS);
    child.on('error', () => fail(invalid()));
    child.stdout.on('data', chunk => {
      if (failure) return;
      size += chunk.length;
      if (size > MAX_PCM_BYTES) return fail(new Error('Voice clips must be 15 seconds or shorter.'));
      chunks.push(chunk);
    });
    child.stderr.on('data', chunk => {
      stderrSize += chunk.length;
      if (stderrSize > MAX_STDERR_BYTES) fail(invalid());
    });
    child.stdin.on('error', () => fail(invalid()));
    child.stdout.on('error', () => fail(invalid()));
    child.stderr.on('error', () => fail(invalid()));
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (failure) return reject(failure);
      if (code !== 0 || !size || size % 2 !== 0) return reject(invalid());
      resolve(wavFromPcm(Buffer.concat(chunks, size)));
    });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else child.stdin.end(buffer);
  });
}
