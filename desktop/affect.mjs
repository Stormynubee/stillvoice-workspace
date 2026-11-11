import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './affect-models.json' with { type: 'json' };
import { createAffectWorker } from './affect-worker-client.mjs';

export const RPPG_SAMPLES = 36 * 36 * 3;
export const FER_SAMPLES = 3 * 224 * 224;
export const VOICE_RATE = 16_000;

const entry = fileURLToPath(new URL('./affect-worker.mjs', import.meta.url));

export function affectPackStatus(resourceDir, files = manifest.files) {
  const status = { rppg: true, fer: true, voice: true, vad: true };
  for (const [name, spec] of Object.entries(files)) {
    status[spec.pack] &&= existsSync(join(resourceDir, name));
  }
  return status;
}

function sampleView(value, expected) {
  if (value instanceof Float32Array && value.length === expected) return value;
  if (value instanceof ArrayBuffer && value.byteLength === expected * 4) return new Float32Array(value);
  if (ArrayBuffer.isView(value) && value.byteLength === expected * 4) {
    return new Float32Array(value.buffer, value.byteOffset, expected);
  }
  return null;
}

export function validateRppg(buffer, dt) {
  const samples = sampleView(buffer, RPPG_SAMPLES);
  if (!samples || !Number.isFinite(dt) || dt <= 0 || dt > 0.25) throw new Error('Invalid pulse frame.');
  return samples;
}

export function validateFace(buffer) {
  const samples = sampleView(buffer, FER_SAMPLES);
  if (!samples) throw new Error('Invalid expression frame.');
  return samples;
}

export function validateVoice(buffer) {
  const bytes = buffer instanceof ArrayBuffer ? buffer.byteLength : ArrayBuffer.isView(buffer) ? buffer.byteLength : -1;
  if (bytes < VOICE_RATE * 4 * 0.3 || bytes > VOICE_RATE * 4 * 4 || bytes % 4 !== 0) throw new Error('Invalid voice tone clip.');
  return sampleView(buffer, bytes / 4);
}

export function createAffectService({ resourceDir, ortRoot = '', voiceRoot = '', spawn } = {}) {
  // On Windows, Sherpa and onnxruntime-node bring different ONNX Runtime DLLs.
  // Loading them in one process makes the second runtime depend on startup order.
  const vision = createAffectWorker({ entry, args: [resourceDir, ortRoot, '', 'vision'], spawn });
  const speech = createAffectWorker({ entry, args: [resourceDir, '', voiceRoot, 'speech'], spawn });
  const files = () => affectPackStatus(resourceDir);
  return {
    status: () => files(),
    prepare(modality) {
      if (!files()[modality]) return Promise.resolve({ unavailable: true, reason: 'That affect model is not installed.' });
      const worker = modality === 'voice' || modality === 'vad' ? speech : vision;
      return worker.submit({ type: 'prepare', modality }, 40_000);
    },
    stepRppg(buffer, dt) {
      const rgb = validateRppg(buffer, dt);
      if (!files().rppg) return Promise.resolve({ unavailable: true, reason: 'The contactless pulse model is not installed.' });
      return vision.submit({ type: 'rppg-step', rgb, dt }, 8_000);
    },
    inferFace(buffer) {
      const rgb = validateFace(buffer);
      if (!files().fer) return Promise.resolve({ unavailable: true, reason: 'The expression model is not installed.' });
      return vision.submit({ type: 'fer-frame', rgb }, 12_000);
    },
    inferVoice(buffer) {
      const samples = validateVoice(buffer);
      if (!files().voice) return Promise.resolve({ unavailable: true, reason: 'The voice tone model is not installed.' });
      return speech.submit({ type: 'voice-chunk', samples }, 20_000);
    },
    async reset(modality = 'all') {
      const requests = [];
      if (modality !== 'voice' && vision.running()) requests.push(vision.submit({ type: 'reset', modality: 'rppg' }));
      if (modality !== 'rppg' && speech.running()) requests.push(speech.submit({ type: 'reset', modality: 'voice' }));
      await Promise.all(requests);
      return { ready: true };
    },
    close() {
      vision.close();
      speech.close();
    },
  };
}
