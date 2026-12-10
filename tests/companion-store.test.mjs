import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBackup, readBackup } from '../src/core/backup.mjs';
import { createInitialState } from '../src/core/workspace.mjs';
import { allCompanionLines } from '../src/companion/lines.mjs';
import { LINE_GAP_MS, MEMORY_OFF, WELCOME_GAP_MS, companionSenderAllowed, wordCount } from '../src/companion/schema.mjs';
import { companionSenderAllowed as fromStore, createCompanionStore } from '../desktop/companion-store.mjs';

const phrase = 'I like the quiet lakeshore';
const banned = /\b(treatment|symptom|disorder|therapy|diagnose|diagnosis|inner child|left me)\b/i;

function safeStorage({ on = true, backend = 'dpapi' } = {}) {
  return {
    isEncryptionAvailable: () => on,
    getSelectedStorageBackend: () => backend,
    encryptString: text => Buffer.from('v1:' + text, 'utf8'),
    decryptString: buffer => {
      const text = Buffer.from(buffer).toString('utf8');
      if (!text.startsWith('v1:')) throw new Error('bad cipher');
      return text.slice(3);
    },
  };
}

async function openStore(options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-companion-'));
  let clock = options.clock ?? 1_700_000_000_000;
  const store = await createCompanionStore({
    directory, safeStorage: safeStorage(options), platform: options.platform || 'win32', now: () => clock,
  });
  return { store, directory, file: store.file, setClock: value => { clock = value; }, clock: () => clock };
}

function fixture() {
  const workspace = createInitialState();
  return {
    workspace,
    journal: { id: 'journal', schema: 1, activeSubjectId: 'history', subjects: [{ id: 'history', name: 'History' }], entries: [] },
    documents: [], recordings: [], wallpapers: [],
  };
}

test('companion lines stay short and free of clinical or guilt language', () => {
  const lines = allCompanionLines();
  assert.ok(lines.length >= 48);
  for (const line of lines) {
    assert.ok(wordCount(line.text) <= 14, line.language + ' ' + line.key + ' is too long: ' + line.text);
    assert.equal(banned.test(line.text), false, line.text);
  }
});

test('sender gate denies the attendance kiosk', () => {
  assert.equal(companionSenderAllowed({ trusted: true, kiosk: false }), true);
  assert.equal(companionSenderAllowed({ trusted: false, kiosk: true }), false);
  assert.equal(companionSenderAllowed({ trusted: true, kiosk: true }), false);
  assert.equal(fromStore, companionSenderAllowed);
});

test('schema, encryption round trip, delete, forget, and backup exclusion', async () => {
  const { store, directory, file, setClock, clock } = await openStore();
  try {
    assert.equal((await store.handle('status', null, 'kiosk')), null);
    const chosen = await store.handle('choose', { form: 'pet', species: 'lamp-moth', name: 'Glow', palette: 'dusk' });
    assert.equal(chosen.ok, true);
    assert.equal(chosen.form, 'pet');
    assert.equal(chosen.needsChoice, false);
    const raw = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(raw.v, 1);
    assert.equal(raw.name, 'Glow');
    assert.equal(raw.form, 'pet');
    const remembered = await store.handle('remember', { text: phrase });
    assert.equal(remembered.memories[0].text, phrase);
    const stored = await readFile(file, 'utf8');
    assert.equal(stored.includes(phrase), false);
    assert.equal(stored.includes('"vector"'), false);
    const second = await store.handle('remember', { text: 'I like short breaks' });
    assert.equal(second.memories.length, 2);
    const removed = await store.handle('delete', { id: remembered.memories[0].id });
    assert.equal(removed.memories.length, 1);
    assert.equal(removed.memories[0].text, 'I like short breaks');
    const cleared = await store.handle('forget');
    assert.deepEqual(cleared.memories, []);
    await store.handle('remember', { text: phrase });
    setClock(clock() + 1000);
    const first = await store.handle('moment', { source: 'focus-done', eventId: 'focus-1' });
    assert.equal(first.speak, true);
    assert.equal(first.growth.some(item => item.id === 'lamp'), true);
    const again = await store.handle('moment', { source: 'focus-done', eventId: 'focus-1' });
    assert.equal(again.duplicate, true);
    const quiet = await store.handle('moment', { source: 'task-done', eventId: 'task-1' });
    assert.equal(quiet.speak, false);
    assert.equal(quiet.growth.some(item => item.id === 'pebble'), true);
    setClock(clock() + LINE_GAP_MS + 1);
    const later = await store.handle('moment', { source: 'draft-saved', eventId: 'draft-1' });
    assert.equal(later.speak, true);
    const onDisk = await readFile(file, 'utf8');
    assert.equal(onDisk.includes(phrase), false);
    assert.equal(onDisk.includes('A finished focus session'), false);
    const hidden = await store.handle('export', { includeMemories: false });
    assert.equal(hidden.memories, undefined);
    assert.equal(JSON.stringify(hidden).includes(phrase), false);
    const included = await store.handle('export', { includeMemories: true });
    assert.equal(JSON.stringify(included).includes(phrase), false);
    assert.equal(included.memories.length > 0, true);
    const backup = await buildBackup(fixture(), { companion: included, includeCompanionMemories: false });
    assert.equal(backup.includes(phrase), false);
    const read = await readBackup(backup);
    assert.equal(read.companion.name, 'Glow');
    assert.equal(read.companion.memories, undefined);
    const withMemories = await readBackup(await buildBackup(fixture(), { companion: included, includeCompanionMemories: true }));
    assert.equal(JSON.stringify(withMemories.companion).includes(phrase), false);
    assert.ok(withMemories.companion.memories[0].text.length >= 16);
    const subjectOnly = JSON.parse(await buildBackup(fixture(), { subjectId: 'history', companion: included, includeCompanionMemories: true }));
    assert.equal(subjectOnly.data.companion, undefined);
    const younger = await store.handle('choose', {
      form: 'younger-self', name: 'Little me',
      youngerSelf: { age: 8, hair: 'short', skin: 'honey', clothing: 'leaf', glasses: false, item: 'book' },
    });
    assert.equal(younger.form, 'younger-self');
    const youngerFile = await readFile(file, 'utf8');
    assert.equal(youngerFile.includes('data:image'), false);
    assert.equal(youngerFile.includes('"photo"'), false);
    assert.equal(youngerFile.includes('"vector"'), false);
    await store.handle('greet');
    setClock(clock() + WELCOME_GAP_MS + 5);
    const back = await store.handle('greet');
    assert.equal(back.line, 'welcome-back');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('secure storage off keeps memories off and never writes plaintext', async () => {
  const { store, directory, file } = await openStore({ on: false });
  try {
    await store.handle('choose', { form: 'pet', species: 'paper-heron', name: 'Fold', palette: 'mist' });
    const denied = await store.handle('remember', { text: phrase });
    assert.equal(denied.ok, false);
    assert.equal(denied.code, 'insecure');
    assert.equal(denied.message, MEMORY_OFF);
    const status = await store.handle('status');
    assert.equal(status.memory, false);
    assert.equal(status.memoryMessage, MEMORY_OFF);
    const stored = await readFile(file, 'utf8');
    assert.equal(stored.includes(phrase), false);
    const moment = await store.handle('moment', { source: 'task-done', eventId: 'task-off' });
    assert.equal(moment.growth.some(item => item.id === 'pebble'), true);
    assert.equal((await readFile(file, 'utf8')).includes(phrase), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('a damaged companion file is kept aside and the app still starts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-companion-'));
  const file = join(directory, 'companion.json');
  try {
    await writeFile(file, '{');
    const store = await createCompanionStore({ directory, safeStorage: safeStorage(), platform: 'win32' });
    const status = await store.handle('status');
    assert.equal(status.ok, true);
    assert.equal(await readFile(file + '.damaged', 'utf8'), '{');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('linux basic_text storage is treated as unavailable', async () => {
  const { store, directory } = await openStore({ platform: 'linux', backend: 'basic_text' });
  try {
    await store.handle('choose', { form: 'later' });
    const denied = await store.handle('remember', { text: phrase });
    assert.equal(denied.code, 'insecure');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('restore keeps memories out unless the backup sealed them', async () => {
  const { store, directory, file } = await openStore();
  try {
    await store.handle('choose', { form: 'pet', species: 'monsoon-frog', name: 'Rain', palette: 'leaf' });
    await store.handle('remember', { text: phrase });
    const profile = await store.handle('export', { includeMemories: false });
    profile.name = 'Mist';
    const restored = await store.handle('restore', profile);
    assert.equal(restored.name, 'Mist');
    assert.equal(restored.memories[0].text, phrase);
    const poisoned = { ...profile, memories: [{ id: 'x', text: phrase, source: 'said', createdAt: 1 }] };
    const refused = await store.handle('restore', poisoned);
    assert.equal(refused.memories.length, 0);
    assert.equal((await readFile(file, 'utf8')).includes(phrase), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
