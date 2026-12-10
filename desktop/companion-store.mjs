import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  GROWTH, LINE_GAP_MS, MEMORY_OFF, NAME_SUGGESTIONS, PALETTES, SPECIES, WELCOME_GAP_MS,
  cleanName, companionBackupSlice, companionSenderAllowed, emptyCompanion, isMomentSource, sealedMemory, youngerSelfOf,
} from '../src/companion/schema.mjs';

export { companionSenderAllowed };

function secureStorage(safeStorage, platform) {
  return Boolean(safeStorage?.isEncryptionAvailable?.() &&
    (platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text'));
}

function normalize(raw) {
  const base = emptyCompanion();
  if (!raw || raw.v !== 1 || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const youngerSelf = youngerSelfOf(raw.youngerSelf);
  let form = raw.form === 'pet' || raw.form === 'younger-self' || raw.form === 'later' ? raw.form : null;
  const species = SPECIES.includes(raw.species) ? raw.species : null;
  if (form === 'pet' && !species) form = null;
  if (form === 'younger-self' && !youngerSelf) form = null;
  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  return {
    ...base,
    form, species, youngerSelf,
    name: cleanName(raw.name),
    palette: PALETTES.includes(raw.palette) ? raw.palette : 'dusk',
    settings: {
      quiet: settings.quiet === true,
      muted: settings.muted === true,
      off: settings.off === true,
      asleep: settings.asleep === true,
      lastSeen: Number.isFinite(settings.lastSeen) ? settings.lastSeen : 0,
      lastUnprompted: Number.isFinite(settings.lastUnprompted) ? settings.lastUnprompted : 0,
      seen: Array.isArray(settings.seen) ? settings.seen.filter(id => typeof id === 'string').slice(-200) : [],
    },
    growth: Array.isArray(raw.growth) ? raw.growth.filter(item => GROWTH.some(entry => entry.id === item?.id)).slice(0, GROWTH.length) : [],
    memories: Array.isArray(raw.memories) ? raw.memories.filter(item => typeof item?.id === 'string' && typeof item?.text === 'string').slice(0, 40) : [],
  };
}

export async function createCompanionStore({
  directory, safeStorage, platform = process.platform, now = Date.now,
}) {
  const file = join(directory, 'companion.json');
  let value = emptyCompanion();
  try {
    const raw = await readFile(file, 'utf8');
    value = normalize(JSON.parse(raw));
  } catch (error) {
    if (error?.code !== 'ENOENT') await rename(file, file + '.damaged').catch(() => {});
    value = emptyCompanion();
  }
  let queue = Promise.resolve();
  const secure = () => secureStorage(safeStorage, platform);

  function persist(next) {
    const task = queue.then(async () => {
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true });
        await rename(temporary, file);
        value = next;
      } finally { await rm(temporary, { force: true }).catch(() => {}); }
    });
    queue = task.catch(() => {});
    return task;
  }

  function seal(text) {
    if (!secure()) throw new Error(MEMORY_OFF);
    return safeStorage.encryptString(text).toString('base64');
  }

  function open(payload) {
    return safeStorage.decryptString(Buffer.from(payload, 'base64'));
  }

  function memoryView() {
    if (!secure()) return [];
    return value.memories.flatMap(item => {
      try {
        const text = open(item.text);
        if (typeof text !== 'string' || !text.trim()) return [];
        return [{ id: item.id, text, source: item.source, createdAt: item.createdAt, aiOk: item.aiOk === true }];
      } catch { return []; }
    });
  }

  function status() {
    const settings = value.settings;
    return {
      ok: true,
      needsChoice: value.form == null,
      form: value.form,
      species: value.species,
      youngerSelf: value.youngerSelf,
      name: value.name,
      palette: value.palette,
      off: settings.off,
      quiet: settings.quiet,
      muted: settings.muted,
      asleep: settings.asleep,
      away: settings.lastSeen > 0 && now() - settings.lastSeen >= WELCOME_GAP_MS,
      memory: secure(),
      memoryMessage: secure() ? '' : MEMORY_OFF,
      growth: value.growth,
      memories: memoryView(),
      pose: settings.asleep ? 'sleeping' : 'resting',
    };
  }

  function defaultName(form, species) {
    if (form === 'younger-self') return 'Little me';
    return NAME_SUGGESTIONS[species]?.en || 'Friend';
  }

  async function saveIdentity(input, replace) {
    const form = input?.form ?? (replace ? null : value.form);
    if (form === 'later') {
      await persist({ ...value, form: 'later', species: null, youngerSelf: null });
      return { ok: true, ...status() };
    }
    if (form !== 'pet' && form !== 'younger-self') return { ok: false, message: 'Choose a pet or a younger self.' };
    const species = form === 'pet' ? (input?.species ?? (replace ? null : value.species)) : null;
    const youngerSelf = form === 'younger-self' ? (input?.youngerSelf ? youngerSelfOf(input.youngerSelf) : (replace ? null : value.youngerSelf)) : null;
    if (form === 'pet' && !SPECIES.includes(species)) return { ok: false, message: 'Choose one of the four companions.' };
    if (form === 'younger-self' && !youngerSelf) return { ok: false, message: 'Choose an age, hair, skin tone, clothes, glasses, and a held item.' };
    const palette = PALETTES.includes(input?.palette) ? input.palette : (PALETTES.includes(value.palette) ? value.palette : 'dusk');
    const name = cleanName(input?.name) || (replace || !value.name ? defaultName(form, species) : value.name);
    await persist({ ...value, form, species, youngerSelf, name, palette, settings: { ...value.settings, off: false } });
    return { ok: true, ...status() };
  }

  async function remember(text) {
    const sentence = cleanMemory(text);
    if (!sentence) return { ok: false, message: 'Add a few words to remember.' };
    if (!secure()) return { ok: false, code: 'insecure', message: MEMORY_OFF };
    const entry = { id: randomUUID(), text: seal(sentence), source: 'said', createdAt: now(), aiOk: false };
    await persist({ ...value, memories: [...value.memories, entry].slice(-40) });
    return { ok: true, ...status() };
  }

  async function handle(kind, input, role = 'staff') {
    if (role === 'kiosk' || !companionSenderAllowed({ trusted: role !== 'kiosk', kiosk: role === 'kiosk' })) return null;
    if (kind === 'status') return status();
    if (kind === 'choose') return saveIdentity(input, true);
    if (kind === 'update') {
      const settings = {
        ...value.settings,
        quiet: typeof input?.quiet === 'boolean' ? input.quiet : value.settings.quiet,
        muted: typeof input?.muted === 'boolean' ? input.muted : value.settings.muted,
        off: typeof input?.off === 'boolean' ? input.off : value.settings.off,
      };
      const identity = input?.form || input?.name != null || input?.species || input?.palette || input?.youngerSelf;
      if (!identity) {
        await persist({ ...value, settings });
        return { ok: true, ...status() };
      }
      const previous = value;
      value = { ...value, settings };
      const result = await saveIdentity(input, false);
      if (!result?.ok) value = previous;
      return result;
    }
    if (kind === 'remember') return remember(input?.text);
    if (kind === 'delete') {
      await persist({ ...value, memories: value.memories.filter(item => item.id !== input?.id) });
      return { ok: true, ...status() };
    }
    if (kind === 'shareMemory') {
      const aiOk = input?.aiOk === true;
      await persist({ ...value, memories: value.memories.map(item => item.id === input?.id ? { ...item, aiOk } : item) });
      return { ok: true, ...status() };
    }
    if (kind === 'forget') {
      await persist({ ...value, memories: [] });
      return { ok: true, ...status() };
    }
    if (kind === 'greet') {
      const away = value.settings.lastSeen > 0 && now() - value.settings.lastSeen >= WELCOME_GAP_MS;
      const settings = { ...value.settings, lastSeen: now(), asleep: false };
      await persist({ ...value, settings });
      const audible = !settings.muted && !settings.quiet && !settings.off;
      return { ...status(), line: away ? 'welcome-back' : 'greet', speak: audible, prompted: true, away, pose: 'listening' };
    }
    if (kind === 'goodnight') {
      await persist({ ...value, settings: { ...value.settings, asleep: true } });
      const audible = !value.settings.muted && !value.settings.quiet && !value.settings.off;
      return { ...status(), line: 'goodnight', speak: audible, prompted: true, pose: 'sleeping' };
    }
    if (kind === 'moment') return moment(input);
    if (kind === 'export') return companionBackupSlice(value, input?.includeMemories === true);
    if (kind === 'restore') return restore(input);
    return { ok: false, message: 'That companion action is unavailable.' };
  }

  async function moment(input) {
    if (value.form !== 'pet' && value.form !== 'younger-self') return { ok: true, speak: false, ignored: true };
    if (value.settings.off) return { ok: true, speak: false, growth: value.growth };
    const source = input?.source;
    const eventId = typeof input?.eventId === 'string' ? input.eventId.slice(0, 80) : '';
    if (!isMomentSource(source) || !eventId) return { ok: false, message: 'That study moment could not be kept.' };
    if (value.settings.seen.includes(eventId)) return { ok: true, duplicate: true, speak: false, growth: value.growth };
    const seen = [...value.settings.seen, eventId].slice(-200);
    let growth = value.growth;
    let memories = value.memories;
    const next = GROWTH.find(item => item.source === source && !growth.some(have => have.id === item.id));
    if (next) {
      growth = [...growth, { id: next.id, source, createdAt: now() }];
      if (secure()) memories = [...memories, { id: randomUUID(), text: seal(next.text), source: 'growth', createdAt: now() }].slice(-40);
    }
    const audible = !value.settings.muted && !value.settings.quiet && now() - value.settings.lastUnprompted >= LINE_GAP_MS;
    const settings = { ...value.settings, seen, lastUnprompted: audible ? now() : value.settings.lastUnprompted, asleep: false };
    await persist({ ...value, growth, memories, settings });
    return { ...status(), speak: audible, line: audible ? source : null, pose: audible ? 'cheering-quietly' : status().pose };
  }

  async function restore(input) {
    const slice = companionBackupSlice(input, Array.isArray(input?.memories));
    if (!slice) return { ok: false, message: 'That companion backup could not be read.' };
    const memories = Array.isArray(input?.memories) ? input.memories.filter(sealedMemory).slice(0, 40) : value.memories;
    await persist({
      ...value,
      form: slice.form, species: slice.species, youngerSelf: slice.youngerSelf,
      name: slice.name, palette: slice.palette,
      settings: { ...value.settings, ...slice.settings },
      growth: slice.growth, memories,
    });
    return { ok: true, ...status() };
  }

  return { handle, file };
}

function cleanMemory(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim().slice(0, 180);
  return text.length >= 2 ? text : '';
}
