export const CREAM = '#FBF8F3';
export const SAGE = '#54755F';

export const CHIPS = [
  ['light', 'Light', 'lake'],
  ['sound', 'Sound', 'lake'],
  ['movement', 'Movement on screen', 'hands'],
  ['too-many', 'Too many things', 'grounding'],
  ['thoughts', 'Thoughts', 'cyclic-sigh'],
  ['body', 'Body feels tense', 'hands'],
  ['skip', 'Skip', 'cyclic-sigh'],
];

export const TOO_MUCH = ['cyclic-sigh', 'grounding', 'lake', 'hands', 'calm-line'];
export const AFTER_FOCUS = ['cyclic-sigh', 'movement', 'rest'];
export const LADDER_PAUSE = ['cyclic-sigh'];
export const ENERGISE = ['power'];

const GROUNDING = [
  'Rest your hands and let your feet or back meet something supportive.',
  'Pick one nearby object. Notice its color and shape.',
  'Find one sound nearby and one farther away.',
  'Notice the chair beneath you, or the texture of your clothes.',
  'When you are ready, choose one small next step. Or stay here.',
];

export const MOVEMENT = [
  {
    id: 'eyes',
    title: 'Eye rest',
    steps: ['Look at something about 6 metres away.', 'Stay with it for 20 seconds.', 'Blink slowly, then look back when you want to.'],
  },
  {
    id: 'shoulders',
    title: 'Shoulders, neck, and jaw',
    steps: ['Let your shoulders drop.', 'Roll them slowly, one way, then the other. Skip this if it hurts.', 'Rest your tongue and let your jaw hang loose.'],
  },
  {
    id: 'hands',
    title: 'Hand and wrist kindness',
    note: 'Skip anything that hurts your skin or joints.',
    steps: ['Open your hands slowly, then close them slowly.', 'Circle your wrists only as far as is easy.', 'Rest your palms on something cool or soft.'],
  },
  {
    id: 'stand',
    title: 'Stand and stretch',
    optional: true,
    steps: ['If you want to, stand up.', 'Reach your arms up only as far as is easy.', 'Sit back down when you are done.'],
  },
];

export function offersFor(surface) {
  if (surface === 'energise') return [...ENERGISE];
  if (surface === 'ladder') return [...LADDER_PAUSE];
  if (surface === 'companion') return [...AFTER_FOCUS];
  if (surface === 'too-much') return [...TOO_MUCH];
  return [...TOO_MUCH];
}

export function chooseChip(id) {
  const chip = CHIPS.find(item => item[0] === id);
  return { suggestion: chip ? chip[2] : 'cyclic-sigh', saved: false, sent: false };
}

export function groundingScript() {
  return { seconds: 60, lines: GROUNDING.slice() };
}

export function movementOffer(focusMinutes, alreadyOffered) {
  if (alreadyOffered || !(focusMinutes >= 50)) return null;
  return 'movement';
}

export function enterLowStim(previous) {
  return {
    snapshot: structuredClone(previous),
    active: {
      soundsMuted: true,
      companionVoice: 'optional',
      reducedMotion: true,
      cream: CREAM,
      sage: SAGE,
      wallpaper: 'plain',
      notifications: false,
      clockSeconds: false,
      badges: false,
      stuck: 'paused',
      bridge: 'queued',
      largeTargets: true,
      visibleApps: previous.currentApp || 'current',
      focusLock: previous.focusLock === true,
    },
  };
}

export function exitLowStim(entered) {
  return structuredClone(entered.snapshot);
}

export function playbackGain(systemVolume, elapsedMs) {
  const cap = Math.max(0, Math.min(1, Number(systemVolume) || 0)) * 0.6;
  const fade = Math.max(0, Math.min(1, elapsedMs / 1000));
  return cap * fade;
}

export function holdBridge(queue, item, paused) {
  const current = Array.isArray(queue) ? queue.slice() : [];
  if (!item) return { queue: current, visible: paused ? null : null };
  if (!paused) return { queue: current, visible: item };
  if (current.some(entry => entry.id === item.id)) return { queue: current, visible: null };
  return { queue: [...current, item], visible: null };
}

export function releaseBridge(queue) {
  const current = Array.isArray(queue) ? queue.slice() : [];
  return { visible: current[0] || null, queue: current.slice(1) };
}
