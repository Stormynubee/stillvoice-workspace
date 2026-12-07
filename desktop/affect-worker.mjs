import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [resourceDir = '', ortRoot = '', voiceRoot = '', kind] = process.argv.slice(2);

function requireFrom(root, name) {
  const loader = root ? createRequire(join(root, 'affect-entry.cjs')) : createRequire(import.meta.url);
  return loader(name);
}

function requireOptional(name) {
  const roots = [ortRoot, voiceRoot].filter(Boolean);
  for (const root of roots) {
    try { return requireFrom(root, name); } catch { /* Try the next staged runtime. */ }
  }
  try { return requireFrom('', name); } catch { return null; }
}

const paths = {
  rppgModel: join(resourceDir, 'me-rppg', 'model.onnx'),
  rppgState: join(resourceDir, 'me-rppg', 'state.json'),
  ferModel: join(resourceDir, 'emotieff', 'enet_b0_8_va_mtl.onnx'),
  voiceModel: join(resourceDir, 'sensevoice', 'model.int8.onnx'),
  voiceTokens: join(resourceDir, 'sensevoice', 'tokens.txt'),
  vadModel: join(resourceDir, 'vad', 'silero_vad.onnx'),
};

let ort;
let rppgSession;
let rppgState;
let rppgInitial;
let ferSession;
let recognizer;
let vad;

function packStatus() {
  return {
    rppg: existsSync(paths.rppgModel) && existsSync(paths.rppgState),
    fer: existsSync(paths.ferModel),
    voice: existsSync(paths.voiceModel) && existsSync(paths.voiceTokens),
    vad: existsSync(paths.vadModel),
  };
}

function flattenTensor(value) {
  const dims = [];
  let cursor = value;
  while (Array.isArray(cursor)) {
    dims.push(cursor.length);
    cursor = cursor[0];
  }
  if (!dims.length || typeof cursor !== 'number') throw new Error('Invalid pulse state.');
  const data = new Float32Array(dims.reduce((product, dim) => product * dim, 1));
  let offset = 0;
  const walk = node => {
    if (!Array.isArray(node)) throw new Error('Invalid pulse state.');
    if (typeof node[0] !== 'object') {
      for (let index = 0; index < node.length; index += 1) data[offset++] = node[index];
      return;
    }
    for (const child of node) walk(child);
  };
  walk(value);
  if (offset !== data.length) throw new Error('Invalid pulse state.');
  return { dims, data };
}

async function loadRppg() {
  if (rppgSession) return true;
  ort = requireOptional('onnxruntime-node');
  if (!ort || !packStatus().rppg) return false;
  const parsed = JSON.parse(await readFile(paths.rppgState, 'utf8'));
  rppgInitial = new Map(Object.entries(parsed).map(([name, value]) => [name, flattenTensor(value)]));
  rppgSession = await ort.InferenceSession.create(paths.rppgModel, {
    executionProviders: ['cpu'], intraOpNumThreads: 2, interOpNumThreads: 1,
  });
  resetRppg();
  return true;
}

function resetRppg() {
  if (!rppgSession || !rppgInitial) return;
  rppgState = new Map();
  for (const name of rppgSession.inputNames) {
    const spec = rppgInitial.get(name);
    if (!spec) continue;
    rppgState.set(name, new ort.Tensor('float32', spec.data.slice(0), spec.dims));
  }
}

async function stepRppg(rgb, dt) {
  if (!await loadRppg()) return { unavailable: true };
  const inputs = rppgSession.inputNames;
  const imageName = inputs.find(name => name.includes('arg_0')) ?? inputs[0];
  const dtName = inputs.find(name => name.includes('Mul_37')) ?? inputs.find(name => name !== imageName && !rppgState.has(name));
  const image = new ort.Tensor('float32', rgb, [1, 1, 36, 36, 3]);
  const feeds = { [imageName]: image };
  if (dtName) feeds[dtName] = new ort.Tensor('float32', Float32Array.of(dt), [1]);
  for (const [name, tensor] of rppgState) feeds[name] = tensor;
  const result = await rppgSession.run(feeds);
  const outputs = rppgSession.outputNames;
  const pulse = Number(result[outputs[0]]?.data?.[0]);
  const stateNames = inputs.filter(name => name !== imageName && name !== dtName);
  for (let index = 0; index < stateNames.length; index += 1) {
    const output = result[outputs[index + 1]];
    if (output) rppgState.set(stateNames[index], output);
  }
  return { bvp: pulse };
}

function softmax(logits) {
  const max = Math.max(...logits);
  const exps = logits.map(value => Math.exp(value - max));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map(value => value / sum);
}

async function inferFace(rgb) {
  if (!ferSession) {
    ort = requireOptional('onnxruntime-node');
    if (!ort || !packStatus().fer) return { unavailable: true };
    ferSession = await ort.InferenceSession.create(paths.ferModel, {
      executionProviders: ['cpu'], intraOpNumThreads: 2, interOpNumThreads: 1,
    });
  }
  const input = ferSession.inputNames[0];
  const result = await ferSession.run({ [input]: new ort.Tensor('float32', rgb, [1, 3, 224, 224]) });
  const data = [...result[ferSession.outputNames[0]].data];
  const logits = data.slice(0, 8);
  return {
    logits,
    probs: softmax(logits),
    valence: data.at(-2) ?? 0,
    arousal: data.at(-1) ?? 0,
  };
}

function loadVoice() {
  if (recognizer) return true;
  const sherpa = requireOptional('sherpa-onnx-node');
  if (!sherpa || !packStatus().voice) return false;
  recognizer = new sherpa.OfflineRecognizer({
    modelConfig: {
      senseVoice: { model: paths.voiceModel, language: 'auto', useInverseTextNormalization: 0 },
      tokens: paths.voiceTokens,
      numThreads: 2,
      provider: 'cpu',
    },
  });
  if (packStatus().vad) {
    try {
      vad = new sherpa.Vad({
        sileroVad: {
          model: paths.vadModel, threshold: 0.5, minSilenceDuration: 0.35,
          minSpeechDuration: 0.25, windowSize: 512,
        },
        sampleRate: 16_000, numThreads: 1, provider: 'cpu',
      }, 30);
    } catch {
      vad = null;
    }
  }
  return true;
}

function speechPresent(samples) {
  if (!vad) return true;
  try {
    vad.reset();
    vad.acceptWaveform(samples);
    vad.flush();
    const present = vad.isDetected() || !vad.isEmpty();
    while (!vad.isEmpty()) vad.pop();
    return present;
  } catch {
    return true;
  }
}

function inferVoice(samples) {
  if (!loadVoice()) return { unavailable: true };
  if (!speechPresent(samples)) return { hasSpeech: false, emotion: '', event: '', lang: '' };
  const stream = recognizer.createStream();
  stream.acceptWaveform({ samples, sampleRate: 16_000 });
  recognizer.decode(stream);
  const result = recognizer.getResult(stream);
  return {
    hasSpeech: Boolean(result.emotion || result.event || result.lang),
    emotion: result.emotion || '',
    event: result.event || '',
    lang: result.lang || '',
  };
}

process.on('message', async message => {
  try {
    if (!message || typeof message.type !== 'string') throw new Error('invalid');
    if (message.type === 'status') {
      process.send({ packs: packStatus() });
      return;
    }
    if (message.type === 'prepare') {
      let ready = false;
      if (kind === 'vision') {
        if (message.modality === 'rppg') ready = await loadRppg();
        if (message.modality === 'fer') ready = !(await inferFace(new Float32Array(3 * 224 * 224))).unavailable;
      } else if (kind === 'speech') {
        if (message.modality === 'voice') ready = loadVoice();
        if (message.modality === 'vad') ready = loadVoice() && Boolean(vad);
      }
      process.send(ready ? { ready, packs: packStatus() } : { unavailable: true });
      return;
    }
    if (kind === 'vision' && message.type === 'rppg-step') {
      if (!(message.rgb instanceof Float32Array) || message.rgb.length !== 36 * 36 * 3) throw new Error('invalid');
      process.send(await stepRppg(message.rgb, message.dt));
      return;
    }
    if (kind === 'vision' && message.type === 'fer-frame') {
      if (!(message.rgb instanceof Float32Array) || message.rgb.length !== 3 * 224 * 224) throw new Error('invalid');
      process.send(await inferFace(message.rgb));
      return;
    }
    if (kind === 'speech' && message.type === 'voice-chunk') {
      if (!(message.samples instanceof Float32Array)) throw new Error('invalid');
      process.send(inferVoice(message.samples));
      return;
    }
    if (message.type === 'reset') {
      if (message.modality === 'rppg' || message.modality === 'all') resetRppg();
      if ((message.modality === 'voice' || message.modality === 'all') && vad) vad.reset();
      process.send({ ready: true });
      return;
    }
    if (message.type === 'unload') {
      rppgSession = undefined;
      ferSession = undefined;
      recognizer = undefined;
      vad = undefined;
      rppgState = undefined;
      process.send({ ready: true });
      return;
    }
    throw new Error('invalid');
  } catch {
    process.send({ error: 'The local affect engine could not read that sample.' });
  }
});
