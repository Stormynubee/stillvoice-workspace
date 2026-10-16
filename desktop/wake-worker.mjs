import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import manifest from './wake-model.json' with { type: 'json' };

const [modelDir, addonRoot] = process.argv.slice(2);
const requireAddon = addonRoot ? createRequire(join(addonRoot, 'voice-entry.cjs')) : createRequire(import.meta.url);
let spotter;
let stream;

async function start() {
  for (const [name, hash] of Object.entries(manifest.files)) {
    const digest = createHash('sha256').update(await readFile(join(modelDir, name))).digest('hex');
    if (digest !== hash) throw new Error('Wake pack integrity check failed');
  }
  const keywordsFile = join(modelDir, 'stillvoice-keyword.txt');
  if (await readFile(keywordsFile, 'utf8') !== manifest.keyword + '\n') throw new Error('Unexpected wake phrase.');
  const { KeywordSpotter } = requireAddon('sherpa-onnx-node');
  spotter = new KeywordSpotter({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: Object.fromEntries(Object.keys(manifest.files)
        .filter(file => file.endsWith('.onnx')).map(file => [file.split('-')[0], join(modelDir, file)])),
      tokens: join(modelDir, 'tokens.txt'), numThreads: 2, provider: 'cpu',
    },
    keywordsFile, keywordsThreshold: 0.30, maxActivePaths: 8, numTrailingBlanks: 2,
  });
  stream = spotter.createStream();
}

process.on('message', async ({ type, samples }) => {
  try {
    if (type === 'start') {
      await start();
      process.send({ ready: true });
      return;
    }
    if (!stream || type !== 'audio') throw new Error('Wake phrase is not armed.');
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    while (spotter.isReady(stream)) {
      spotter.decode(stream);
      if (spotter.getResult(stream).keyword === 'StillVoice') {
        stream = null;
        process.send({ wake: true });
        return;
      }
    }
    process.send({ wake: false });
  } catch {
    process.send({ error: 'The local wake pack could not start or recognize the phrase.' });
  }
});
