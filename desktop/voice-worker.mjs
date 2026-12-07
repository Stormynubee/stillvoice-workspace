import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import manifest from './voice-model.json' with { type: 'json' };

const [modelDir, addonRoot] = process.argv.slice(2);
const requireAddon = addonRoot ? createRequire(join(addonRoot, 'voice-entry.cjs')) : createRequire(import.meta.url);
let recognizer;

async function loadRecognizer() {
  for (const [file, expected] of Object.entries(manifest.files)) {
    const hash = createHash('sha256').update(await readFile(join(modelDir, file))).digest('hex');
    if (hash !== expected) throw new Error('Voice pack failed verification');
  }
  const { OnlineRecognizer } = requireAddon('sherpa-onnx-node');
  return new OnlineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    modelConfig: {
      transducer: Object.fromEntries(Object.keys(manifest.files)
        .filter(file => file.endsWith('.onnx')).map(file => [file.split('-')[0], join(modelDir, file)])),
      tokens: join(modelDir, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
    },
    decodingMethod: 'greedy_search',
  });
}

process.on('message', async ({ type, samples }) => {
  try {
    recognizer ??= await loadRecognizer();
    if (type === 'prepare') {
      process.send({ ready: true });
      return;
    }
    if (type !== 'recognize') throw new Error('Invalid request');
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples, sampleRate: 16_000 });
    // Let the recognizer flush its tail before reading the final result.
    stream.acceptWaveform({ samples: new Float32Array(4800), sampleRate: 16_000 });
    stream.inputFinished();
    while (recognizer.isReady(stream)) recognizer.decode(stream);
    process.send({ text: recognizer.getResult(stream).text.trim() });
  } catch {
    process.send({ error: 'The local voice pack could not recognize the command.' });
  }
});
