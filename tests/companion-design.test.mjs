import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { HAIR, MOODS, NAME_SUGGESTIONS, OUTFITS, PALETTES, SPECIES, moodOf, youngerSelfOf } from '../src/companion/schema.mjs';
import { phoneCompanionView } from '../src/companion/chat/commands.mjs';
import { createCompanionStore } from '../desktop/companion-store.mjs';

const root = new URL('../', import.meta.url);
const NEW_SPECIES = ['reed-kingfisher', 'lotus-turtle', 'shore-duckling'];
const BANNED = /\b(therapy|treatment|diagnose|clinical|symptom|stress level|proven to)\b/i;
const OLD_YOUNGER = { age: 7, hair: 'tied', skin: 'bronze', clothing: 'clay', glasses: false, item: 'pencil' };

function safeStorage() {
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'dpapi',
    encryptString: text => new TextEncoder().encode('v1:' + text),
    decryptString: bytes => new TextDecoder().decode(bytes).slice(3),
  };
}

async function renderer() {
  const cache = new URL('node_modules/.cache/', root).pathname;
  await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(join(cache, 'stillvoice-figure-'));
  const file = join(directory, 'figure.mjs');
  const result = await build({
    stdin: {
      contents: `import { renderToStaticMarkup } from 'react-dom/server';
        import { createElement } from 'react';
        import Figure from './src/companion/Figure.jsx';
        export const render = props => renderToStaticMarkup(createElement(Figure, props));`,
      resolveDir: new URL('.', root).pathname, loader: 'jsx',
    },
    bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', write: false, logLevel: 'silent',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
  });
  await writeFile(file, result.outputFiles[0].text);
  const module = await import(pathToFileURL(file).href);
  return { render: module.render, done: () => rm(directory, { recursive: true, force: true }) };
}

test('schema lists seven lakeshore species with en, hi and or names', () => {
  assert.equal(SPECIES.length, 7);
  for (const id of NEW_SPECIES) assert.ok(SPECIES.includes(id), id);
  for (const id of SPECIES) for (const language of ['en', 'hi', 'or']) assert.ok(NAME_SUGGESTIONS[id]?.[language]?.trim(), id + ' ' + language);
});

test('store accepts new species and still rejects unknown ones', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-companion-design-'));
  try {
    const store = await createCompanionStore({ directory, safeStorage: safeStorage(), platform: 'win32', now: () => 1_700_000_000_000 });
    for (const species of NEW_SPECIES) {
      const result = await store.handle('choose', { form: 'pet', species, palette: 'mist' });
      assert.equal(result.ok, true, species);
      assert.equal(result.species, species);
      assert.equal(result.name, NAME_SUGGESTIONS[species].en);
    }
    const unknown = await store.handle('choose', { form: 'pet', species: 'sea-dragon', palette: 'dusk' });
    assert.equal(unknown.ok, false);
    const raw = JSON.parse(await readFile(store.file, 'utf8'));
    assert.equal(raw.species, 'shore-duckling');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('old younger-self data still loads and gains a default outfit', async () => {
  assert.deepEqual(youngerSelfOf(OLD_YOUNGER), { ...OLD_YOUNGER, outfit: 'tee' });
  assert.equal(youngerSelfOf({ ...OLD_YOUNGER, outfit: 'cape' }), null);
  assert.ok(HAIR.length >= 6);
  assert.ok(OUTFITS.length >= 3);
  for (const hair of HAIR) for (const outfit of OUTFITS) assert.ok(youngerSelfOf({ ...OLD_YOUNGER, hair, outfit }), hair + ' ' + outfit);
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-companion-old-'));
  try {
    const file = join(directory, 'companion.json');
    await writeFile(file, JSON.stringify({ v: 1, form: 'younger-self', youngerSelf: OLD_YOUNGER, name: 'Little me', palette: 'dusk', settings: {}, growth: [{ id: 'lamp' }], memories: [] }));
    const store = await createCompanionStore({ directory, safeStorage: safeStorage(), platform: 'win32', now: () => 1_700_000_000_000 });
    const status = await store.handle('status');
    assert.equal(status.form, 'younger-self');
    assert.equal(status.youngerSelf.hair, 'tied');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('moods map to existing poses and never include a sad face', () => {
  assert.deepEqual(MOODS, ['calm', 'curious', 'glad', 'listening', 'sleepy']);
  assert.equal(moodOf({ pose: 'resting' }), 'calm');
  assert.equal(moodOf({ pose: 'listening' }), 'listening');
  assert.equal(moodOf({ pose: 'cheering-quietly' }), 'glad');
  assert.equal(moodOf({ pose: 'sleeping' }), 'sleepy');
  assert.equal(moodOf({ pose: 'resting', asleep: true }), 'sleepy');
  assert.equal(moodOf({ pose: 'resting', quiet: true }), 'sleepy');
  assert.equal(moodOf({ pose: 'resting', waiting: true }), 'curious');
});

test('phone state view keeps known species only', () => {
  assert.equal(phoneCompanionView({ species: 'lotus-turtle' }).species, 'lotus-turtle');
  assert.equal(phoneCompanionView({ species: 'sea-dragon' }).species, '');
});

test('every species, palette, mood and younger self renders an illustrated figure', async () => {
  const { render, done } = await renderer();
  try {
    const sizes = new Set();
    for (const species of SPECIES) {
      const looks = new Set();
      for (const palette of PALETTES) {
        for (const mood of MOODS) {
          const svg = render({ species, palette, mood, growth: ['lamp', 'pebble', 'boat', 'reed', 'firefly'] });
          assert.ok(!svg.includes('NaN') && !svg.includes('undefined'), species + ' ' + palette + ' ' + mood);
          assert.ok(svg.includes('cf-blink') || mood === 'glad' || mood === 'sleepy', species + ' blinks');
          assert.ok(svg.includes('cf-breathe'), species + ' breathes');
          for (const mark of ['lamp', 'pebble', 'boat', 'reed', 'firefly']) assert.ok(svg.includes(`data-mark="${mark}"`), mark);
          looks.add(svg.replace(/cf[A-Za-z0-9]+/g, ''));
        }
      }
      assert.equal(looks.size, PALETTES.length * MOODS.length, species + ' differs by palette and mood');
      sizes.add(render({ species, framing: 'portrait' }).match(/viewBox="([^"]+)"/)[1]);
    }
    assert.equal(sizes.size, SPECIES.length);
    for (const hair of HAIR) for (const outfit of OUTFITS) {
      const svg = render({ youngerSelf: { ...OLD_YOUNGER, hair, outfit, glasses: true, item: 'kite' }, mood: 'calm' });
      assert.ok(!svg.includes('NaN'), hair + ' ' + outfit);
    }
    assert.ok(!render({ youngerSelf: { hair: 'short', skin: 'honey', shirt: 'x' } }).includes('NaN'), 'phone younger view renders');
    assert.ok(!render({ youngerSelf: OLD_YOUNGER, pose: 'sleeping' }).includes('NaN'));
  } finally {
    await done();
  }
});

test('painted art is local, small, and the preview harness stays out of the build inputs', async () => {
  const files = await readdir(new URL('public/companion/', root));
  assert.deepEqual(files.sort(), ['card-' + 'lamp-moth.webp', ...SPECIES.filter(id => id !== 'lamp-moth').map(id => 'card-' + id + '.webp'), 'lakeshore.webp'].sort());
  for (const file of files) assert.ok((await stat(new URL('public/companion/' + file, root))).size <= 250 * 1024, file);
  const config = await readFile(new URL('vite.config.js', root), 'utf8');
  assert.equal(/preview/.test(config.match(/input:\s*{[^}]*}/)[0]), false);
});

test('companion design copy has no banned words and the renderer imports no node modules', async () => {
  const sources = ['src/companion/copy.mjs', 'src/companion/CompanionEditor.jsx', 'src/companion/Companion.jsx', 'src/companion/Figure.jsx',
    'src/companion/figure/parts.jsx', 'src/companion/figure/pets.jsx', 'src/companion/figure/Younger.jsx', 'src/companion/figure/Marks.jsx',
    'src/companion/figure/tones.mjs', 'src/companion/schema.mjs'];
  for (const path of sources) {
    const text = await readFile(new URL(path, root), 'utf8');
    assert.equal(BANNED.test(text), false, path);
    assert.equal(/from ['"]node:|\bBuffer\b/.test(text), false, path);
  }
  assert.match(await readFile(new URL('src/companion/CompanionEditor.jsx', root), 'utf8'), /Illustrations made with AI\./);
});
