export const SPECIES = ['lamp-moth', 'pebble-otter', 'paper-heron', 'monsoon-frog', 'reed-kingfisher', 'lotus-turtle', 'shore-duckling'];
export const PALETTES = ['dusk', 'mist', 'leaf'];
export const HAIR = ['short', 'long', 'tied', 'curls', 'braids', 'bun', 'wavy'];
export const SKIN = ['sand', 'peach', 'amber', 'honey', 'bronze', 'copper', 'brown', 'deep'];
export const CLOTHING = ['leaf', 'dusk', 'indigo', 'clay'];
export const HELD_ITEMS = ['book', 'kite', 'pencil'];
export const OUTFITS = ['tee', 'kurta', 'frock', 'dungarees'];
export const MOODS = ['calm', 'curious', 'glad', 'listening', 'sleepy'];
export const FORMS = ['pet', 'younger-self', 'later'];
export const MEMORY_OFF = 'Secure storage is unavailable, so memories stay off.';
export const WELCOME_GAP_MS = 6 * 60 * 60 * 1000;
export const LINE_GAP_MS = 10 * 60 * 1000;

export const NAME_SUGGESTIONS = {
  'lamp-moth': { en: 'Glow', hi: 'ज्योति', or: 'ଆଲୋ' },
  'pebble-otter': { en: 'Pebble', hi: 'कंकड़', or: 'କଙ୍କଡ଼' },
  'paper-heron': { en: 'Fold', hi: 'कागज़', or: 'କାଗଜ' },
  'monsoon-frog': { en: 'Rain', hi: 'बादल', or: 'ମେଘ' },
  // hi/or names below need a native check (docs/companion/gap-list.md).
  'reed-kingfisher': { en: 'Reed', hi: 'सरकंडा', or: 'ନଳ' },
  'lotus-turtle': { en: 'Lotus', hi: 'कमल', or: 'ପଦ୍ମ' },
  'shore-duckling': { en: 'Ripple', hi: 'लहर', or: 'ଢେଉ' },
};

export const PALETTE_COLORS = {
  dusk: { fur: '#54755F', glow: '#E7B86A', paper: '#FBF8F3', ink: '#24382C', belly: '#E7D7C3' },
  mist: { fur: '#6E8494', glow: '#F2E3C8', paper: '#F7F4EF', ink: '#2C3A44', belly: '#E6EEF2' },
  leaf: { fur: '#6E8B54', glow: '#F0D58A', paper: '#FBF8F3', ink: '#2A3A24', belly: '#E4EBCB' },
};

export const SKIN_COLORS = {
  sand: '#F3D5C4', peach: '#E8B59A', amber: '#D39A6A', honey: '#C68642',
  bronze: '#A56B3C', copper: '#8D5524', brown: '#6B3E26', deep: '#3D2914',
};

export const CLOTHING_COLORS = { leaf: '#6E8B54', dusk: '#54755F', indigo: '#3E4C7A', clay: '#A15C38' };

export const GROWTH = [
  { id: 'lamp', source: 'focus-done', text: 'A finished focus session brought a small lamp.' },
  { id: 'pebble', source: 'task-done', text: 'A finished task set a pebble by the water.' },
  { id: 'boat', source: 'draft-saved', text: 'A saved draft folded a paper boat.' },
  { id: 'reed', source: 'focus-done', text: 'Another finished focus grew a reed.' },
  { id: 'firefly', source: 'task-done', text: 'Another finished task lit a firefly.' },
];

const MOMENT_SOURCES = new Set(['focus-start', 'focus-done', 'draft-saved', 'task-done', 'break-finished']);

export function companionSenderAllowed({ trusted = false, kiosk = false } = {}) {
  return trusted === true && kiosk === false;
}

export function emptyCompanion() {
  return {
    v: 1, form: null, species: null, youngerSelf: null, name: '', palette: 'dusk',
    settings: { quiet: false, muted: false, off: false, asleep: false, lastSeen: 0, lastUnprompted: 0, seen: [] },
    growth: [], memories: [],
  };
}

export function cleanName(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function youngerSelfOf(input) {
  const age = Number(input?.age);
  if (!Number.isInteger(age) || age < 6 || age > 12) return null;
  if (!HAIR.includes(input?.hair) || !SKIN.includes(input?.skin) || !CLOTHING.includes(input?.clothing)) return null;
  if (typeof input?.glasses !== 'boolean' || !HELD_ITEMS.includes(input?.item)) return null;
  const outfit = input?.outfit == null ? 'tee' : input.outfit;
  if (!OUTFITS.includes(outfit)) return null;
  return { age, hair: input.hair, skin: input.skin, clothing: input.clothing, glasses: input.glasses, item: input.item, outfit };
}

export function youngerScale(age) {
  const years = Number.isInteger(age) ? Math.min(12, Math.max(6, age)) : 8;
  return 0.86 + (years - 6) * 0.03;
}

export function moodOf({ pose, asleep = false, quiet = false, waiting = false } = {}) {
  if (asleep || quiet || pose === 'sleeping') return 'sleepy';
  if (pose === 'cheering-quietly') return 'glad';
  if (pose === 'listening') return 'listening';
  if (waiting) return 'curious';
  return 'calm';
}

export function isMomentSource(source) {
  return MOMENT_SOURCES.has(source);
}

export function companionBackupSlice(profile, includeMemories = false) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const settings = profile.settings && typeof profile.settings === 'object' ? profile.settings : {};
  const slice = {
    v: 1,
    form: FORMS.includes(profile.form) ? profile.form : null,
    species: SPECIES.includes(profile.species) ? profile.species : null,
    youngerSelf: youngerSelfOf(profile.youngerSelf),
    name: cleanName(profile.name),
    palette: PALETTES.includes(profile.palette) ? profile.palette : 'dusk',
    settings: { quiet: settings.quiet === true, muted: settings.muted === true, off: settings.off === true },
    growth: Array.isArray(profile.growth) ? profile.growth.filter(item => GROWTH.some(entry => entry.id === item?.id))
      .slice(0, GROWTH.length).map(item => ({ id: item.id, source: item.source, createdAt: item.createdAt })) : [],
  };
  if (includeMemories && Array.isArray(profile.memories)) {
    slice.memories = profile.memories.filter(item => sealedMemory(item)).slice(0, 40);
  }
  if (profile.includeStuckCounts === true && profile.stuckCounts && typeof profile.stuckCounts === 'object') {
    slice.stuckCounts = Object.fromEntries(Object.entries(profile.stuckCounts).slice(0, 8).map(([id, row]) => [id, {
      offered: Number(row?.offered) || 0, accepted: Number(row?.accepted) || 0, dismissed: Number(row?.dismissed) || 0,
    }]));
  }
  return slice;
}

export function sealedMemory(item) {
  return Boolean(item && typeof item.id === 'string' && typeof item.text === 'string'
    && /^[A-Za-z0-9+/=]+$/.test(item.text) && item.text.length >= 16 && !/\s/.test(item.text));
}

export function wordCount(text) {
  return String(text).trim().split(/\s+/).filter(Boolean).length;
}
