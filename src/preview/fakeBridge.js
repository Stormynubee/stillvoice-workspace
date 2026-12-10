import { GROWTH, SPECIES, cleanName, youngerSelfOf } from '../companion/schema.mjs';

// Dev-only fake of the desktop companion bridge. Invented demo data, kept in memory, never written to disk.
export const DEMO_YOUNGER = { age: 9, hair: 'braids', skin: 'amber', clothing: 'indigo', glasses: true, item: 'kite', outfit: 'kurta' };
const OLD_YOUNGER = { age: 7, hair: 'tied', skin: 'bronze', clothing: 'clay', glasses: false, item: 'pencil' };
const day = index => Date.UTC(2026, 10, 2 + index, 9);
const marks = count => GROWTH.slice(0, count).map((item, index) => ({ id: item.id, source: item.source, createdAt: day(index) }));

function demoState() {
  return {
    form: 'pet', species: 'pebble-otter', youngerSelf: null, name: 'Pip', palette: 'dusk',
    quiet: false, muted: false, off: false, asleep: false, growth: marks(3),
    memories: [
      { id: 'demo-1', text: 'Remember that I like the lamp on.', source: 'said', createdAt: day(0), aiOk: false },
      { id: 'demo-2', text: 'Remember that I like short breaks by the window.', source: 'said', createdAt: day(1), aiOk: false },
    ],
  };
}

export function createFakeBridge() {
  let state = demoState();
  let failNext = false;
  let seq = 0;
  const listeners = new Set();
  const notify = () => {
    globalThis.dispatchEvent(new CustomEvent('stillvoice:companion-updated', { detail: { ok: true } }));
    listeners.forEach(fn => fn());
  };
  const status = () => ({
    ok: true, needsChoice: state.form == null, form: state.form, species: state.species, youngerSelf: state.youngerSelf,
    name: state.name, palette: state.palette, off: state.off, quiet: state.quiet, muted: state.muted, asleep: state.asleep,
    memory: true, memoryMessage: '', growth: state.growth, memories: state.memories, pose: state.asleep ? 'sleeping' : 'resting',
  });

  function identity(input = {}) {
    if (failNext) { failNext = false; listeners.forEach(fn => fn()); return Promise.reject(new Error('fake save failure')); }
    if (input.form === 'later') { state = { ...state, form: 'later', species: null, youngerSelf: null }; return { ok: true, ...status() }; }
    const form = input.form || state.form;
    if (form === 'pet' && !SPECIES.includes(input.species || state.species)) return { ok: false, message: 'Choose one of the companions.' };
    const youngerSelf = form === 'younger-self' ? youngerSelfOf(input.youngerSelf || state.youngerSelf) : null;
    if (form === 'younger-self' && !youngerSelf) return { ok: false, message: 'Choose an age, hair, skin tone, clothes, glasses, and a held item.' };
    state = {
      ...state, form, youngerSelf, species: form === 'pet' ? input.species || state.species : null,
      palette: input.palette || state.palette, name: cleanName(input.name) || state.name || (form === 'pet' ? 'Glow' : 'Little me'), off: false,
    };
    return { ok: true, ...status() };
  }

  async function companion(kind, value = {}) {
    if (kind === 'status' || kind === 'export') return status();
    if (kind === 'choose') return identity(value);
    if (kind === 'update') {
      if (value.form || value.species || value.palette || value.youngerSelf || value.name != null) return identity(value);
      for (const key of ['quiet', 'muted', 'off']) if (typeof value[key] === 'boolean') state = { ...state, [key]: value[key] };
      return { ok: true, ...status() };
    }
    if (kind === 'greet') { state = { ...state, asleep: false }; return { ...status(), speak: true, line: 'greet', pose: 'listening' }; }
    if (kind === 'goodnight') { state = { ...state, asleep: true }; return { ...status(), speak: true, line: 'goodnight', pose: 'sleeping' }; }
    if (kind === 'moment') return { ...status(), speak: false, line: null };
    if (kind === 'remember') {
      state = { ...state, memories: [...state.memories, { id: 'demo-' + (++seq + 2), text: value.text, source: 'said', createdAt: Date.now(), aiOk: false }] };
      return { ok: true, ...status() };
    }
    if (kind === 'delete') { state = { ...state, memories: state.memories.filter(item => item.id !== value.id) }; return { ok: true, ...status() }; }
    if (kind === 'shareMemory') {
      state = { ...state, memories: state.memories.map(item => item.id === value.id ? { ...item, aiOk: value.aiOk === true } : item) };
      return { ok: true, ...status() };
    }
    if (kind === 'forget') { state = { ...state, memories: [] }; return { ok: true, ...status() }; }
    if (kind === 'brainStatus') return { ok: true, provider: 'off', keySaved: false, cloudOff: false, monthlyCap: 0, used: 0, maxWords: 80, local: false };
    if (kind === 'brainQuestion' || kind === 'brainSkip' || kind === 'brainCancel') return { ok: true, question: null };
    if (kind === 'brainAsk') return { ok: true, tag: 'person', text: 'I heard you. That can be enough for now.' };
    return { ok: false };
  }

  const control = {
    get state() { return status(); },
    get failNext() { return failNext; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(patch) { state = { ...state, ...patch }; notify(); },
    setFailNext(on) { failNext = on === true; notify(); },
    reset() { state = demoState(); notify(); },
    firstRun() { state = { ...demoState(), form: null, species: null, name: '', growth: [] }; notify(); },
    growth(count) { state = { ...state, growth: marks(count) }; notify(); },
    youngerSelf() { state = { ...state, form: 'younger-self', species: null, youngerSelf: DEMO_YOUNGER, name: 'Little me' }; notify(); },
    oldPet() {
      state = { ...demoState(), form: 'pet', species: 'pebble-otter', palette: 'dusk', name: 'Pebble', youngerSelf: null, growth: marks(1) };
      notify();
    },
    oldYounger() {
      state = { ...demoState(), form: 'younger-self', species: null, palette: 'dusk', name: 'Little me', youngerSelf: { ...OLD_YOUNGER }, growth: marks(2) };
      notify();
    },
  };
  return { companion, control };
}

export function installFakeBridge() {
  const bridge = createFakeBridge();
  globalThis.stillvoiceDesktop = {
    companion: bridge.companion,
    privateCheckInAvailable: () => Promise.resolve(false),
  };
  return bridge.control;
}
