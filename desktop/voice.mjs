import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './voice-model.json' with { type: 'json' };
import { validateWave } from './speech.mjs';
import { createVoiceWorker } from './voice-worker-client.mjs';

const entry = fileURLToPath(new URL('./voice-worker.mjs', import.meta.url));
const unavailable = 'Install the local English voice pack to use voice commands.';

function samplesOf(wave) {
  // validateWave has already checked both the PCM format and all chunk boundaries.
  for (let offset = 12; offset < wave.length;) {
    const length = wave.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (wave.toString('ascii', offset, offset + 4) === 'data') {
      return Float32Array.from({ length: length / 2 }, (_, index) => wave.readInt16LE(start + index * 2) / 32768);
    }
    offset = start + length + length % 2;
  }
}

export function createVoiceService({ resourceDir, addonRoot, fallback }) {
  const modelDir = join(resourceDir, manifest.directory);
  const installed = () => Object.keys(manifest.files).every(file => existsSync(join(modelDir, file)));
  const worker = createVoiceWorker({ entry, args: [modelDir, addonRoot ?? ''] });
  let preparing;
  let prepared = false;
  let job;
  let usingFallback = false;

  async function prepare() {
    if (!installed()) {
      if (!fallback?.available()) throw new Error(unavailable);
      return;
    }
    if (prepared && worker.running()) return;
    preparing ??= worker.request({ type: 'prepare' }, 38_000).then(() => { prepared = true; })
      .finally(() => { preparing = undefined; });
    return preparing;
  }

  async function localRecognition(samples) {
    await prepare();
    return worker.request({ type: 'recognize', samples }, 14000);
  }

  return {
    available: () => installed() || Boolean(fallback?.available()),
    prepare,
    async recognize(value) {
      if (job) throw new Error('Voice recognition is already processing a command.');
      const wave = validateWave(value);
      if (wave.length > 262_144) throw new Error('Try a voice command shorter than eight seconds.');
      usingFallback = !installed();
      if (usingFallback && !fallback?.available()) throw new Error(unavailable);
      job = usingFallback ? fallback.transcribe(wave) : localRecognition(samplesOf(wave));
      try {
        const result = await job;
        return { text: result.text.trim().slice(0, 181) };
      } finally {
        job = undefined;
        usingFallback = false;
      }
    },
    cancel() {
      if (usingFallback) void fallback?.cancel?.();
      else if (job || preparing) worker.close();
    },
    close() {
      worker.close();
    },
  };
}
