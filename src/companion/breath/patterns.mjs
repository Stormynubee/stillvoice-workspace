const MINUTE = 60_000;

const CYCLES = {
  'cyclic-sigh': [
    { name: 'inhale', cue: 'Breathe in through your nose', ms: 2000 },
    { name: 'top-up', cue: 'Sip in a little more', ms: 1000 },
    { name: 'exhale', cue: 'Breathe out slowly through your mouth', ms: 6000 },
  ],
  'extended-exhale': [
    { name: 'inhale', cue: 'Breathe in', ms: 4000 },
    { name: 'exhale', cue: 'Breathe out', ms: 6000 },
  ],
  box: [
    { name: 'inhale', cue: 'Breathe in', ms: 4000 },
    { name: 'hold', cue: 'Hold gently', ms: 4000 },
    { name: 'exhale', cue: 'Breathe out', ms: 4000 },
    { name: 'hold', cue: 'Hold gently', ms: 4000 },
  ],
  lake: [
    { name: 'inhale', cue: 'Breathe in', ms: 5000 },
    { name: 'exhale', cue: 'Breathe out', ms: 5000 },
  ],
  'four-seven-eight': [
    { name: 'inhale', cue: 'Breathe in', ms: 4000 },
    { name: 'hold', cue: 'Hold', ms: 7000 },
    { name: 'exhale', cue: 'Breathe out', ms: 8000 },
  ],
};

export const CALM_IDS = ['cyclic-sigh', 'extended-exhale', 'box', 'lake', 'four-seven-eight'];
export const POWER_LIMITS = { rounds: 3, breaths: 30, holdMaxMs: 60_000, closingMs: MINUTE };

export function calmSession(id, { minutes = 2, dropHolds = false } = {}) {
  const cycle = CYCLES[id];
  if (!cycle) return null;
  const steps = dropHolds ? cycle.filter(step => step.name !== 'hold') : cycle.map(step => ({ ...step }));
  const target = Math.min(5, Math.max(1, minutes)) * MINUTE;
  const cycleMs = steps.reduce((sum, step) => sum + step.ms, 0);
  const phases = [];
  let used = 0;
  while (used + cycleMs <= target) {
    phases.push(...steps.map(step => ({ ...step })));
    used += cycleMs;
  }
  if (target - used > 0) phases.push({ name: 'rest', cue: 'Breathe in your own time', ms: target - used });
  return {
    id,
    group: 'calm',
    evidence: id === 'four-seven-eight' ? 'traditional; weaker evidence' : 'calm',
    phases,
    totalMs: phases.reduce((sum, step) => sum + step.ms, 0),
  };
}

export function powerSession() {
  const rounds = [];
  for (let round = 1; round <= POWER_LIMITS.rounds; round += 1) {
    const breaths = [];
    for (let count = 1; count <= POWER_LIMITS.breaths; count += 1) {
      breaths.push({ name: 'inhale', ms: 1500, round, count });
      breaths.push({ name: 'exhale', ms: 1500, round, count });
    }
    rounds.push({
      round,
      breaths,
      hold: { name: 'hold', maxMs: POWER_LIMITS.holdMaxMs, forced: false, endCue: 'breathe in now' },
      recovery: [
        { name: 'recovery-in', ms: 2000, round },
        { name: 'recovery-out', ms: 4000, round },
      ],
    });
  }
  return { id: 'power', group: 'energise', rounds, closing: calmSession('lake', { minutes: 1 }) };
}

export function tickHold(elapsedMs) {
  const elapsed = Math.max(0, elapsedMs);
  if (elapsed >= POWER_LIMITS.holdMaxMs) return { ended: true, cue: 'breathe in now' };
  return { ended: false, remainingMs: POWER_LIMITS.holdMaxMs - elapsed };
}

export function stopToCalm() {
  return {
    cue: 'Breathe in your own time',
    phases: calmSession('lake', { minutes: 1 }).phases,
  };
}

export function powerAllowed({
  seated = false, awayFromWater = false, ageBand = '13-17', unlocked = false, focusLocked = false, lowStim = false,
} = {}) {
  if (focusLocked || lowStim) return { ok: false, reason: 'place' };
  if (ageBand !== '18-plus' && unlocked !== true) return { ok: false, reason: 'locked' };
  if (seated !== true || awayFromWater !== true) return { ok: false, reason: 'confirm' };
  return { ok: true };
}

export function phaseAt(session, elapsedMs) {
  let cursor = 0;
  for (const phase of session?.phases || []) {
    if (elapsedMs < cursor + phase.ms) return { ...phase, intoMs: elapsedMs - cursor };
    cursor += phase.ms;
  }
  return null;
}
