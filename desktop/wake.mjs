import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './wake-model.json' with { type: 'json' };
import { createVoiceWorker } from './voice-worker-client.mjs';

const entry = fileURLToPath(new URL('./wake-worker.mjs', import.meta.url));
const FRAME_SAMPLES = 2048;

export function createWakeService({ resourceDir, addonRoot }) {
  const modelDir = join(resourceDir, manifest.directory);
  const available = () => [...Object.keys(manifest.files), 'stillvoice-keyword.txt']
    .every(file => existsSync(join(modelDir, file)));
  const worker = createVoiceWorker({ entry, args: [modelDir, addonRoot ?? ''] });
  let generation = 0;
  let active = null;

  function stop(id) {
    if (id !== undefined && id !== active) return;
    active = null;
    worker.close();
  }

  return {
    available,
    async start() {
      if (!available()) throw new Error('Install the local wake phrase pack first.');
      stop();
      const id = active = ++generation;
      try {
        await worker.request({ type: 'start' }, 22_000);
        if (active !== id) throw new Error('Wake phrase listening was cancelled.');
        return id;
      } catch (error) {
        stop(id);
        throw error;
      }
    },
    async feed(id, audio) {
      if (id !== active || !worker.running()) throw new Error('Wake phrase is not listening.');
      if (!(audio instanceof ArrayBuffer) || audio.byteLength !== FRAME_SAMPLES * 4) {
        throw new Error('Wake phrase expects one 128 ms audio block.');
      }
      const samples = new Float32Array(audio);
      if (!samples.every(sample => Number.isFinite(sample) && Math.abs(sample) <= 1.01)) throw new Error('Invalid PCM audio.');
      const result = await worker.request({ type: 'audio', samples }, 2400);
      if (id !== active) return false;
      if (result.wake) stop(id);
      return result.wake === true;
    },
    stop,
  };
}
