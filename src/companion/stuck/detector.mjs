const ALLOWED = new Set(['type', 't', 'app', 'ref']);
const TYPES = new Set(['insert', 'delete', 'undo', 'switch', 'dwell-cancel', 'slow', 'reader', 'task', 'task-progress', 'focus', 'reset', 'self']);

export const THRESHOLDS = {
  gentle: { stallMs: 90_000, churnRatio: 3, churnEvents: 20, cancels: 4, cancelMs: 60_000, slowMs: 20_000, switches: 6, switchMs: 120_000, readerMs: 360_000, readerJumps: 3, taskOpens: 3 },
  balanced: { stallMs: 45_000, churnRatio: 2, churnEvents: 12, cancels: 3, cancelMs: 60_000, slowMs: 12_000, switches: 4, switchMs: 120_000, readerMs: 180_000, readerJumps: 3, taskOpens: 2 },
};

const WHY = {
  s1: 'You paused for a while after writing.',
  s2: 'A lot of recent edits were deletes or undos.',
  s3: 'Selection was cancelled several times, or tracking stayed slow.',
  s4: 'You moved between apps without a change in the work.',
  s5: 'The same reading stayed open without a page change.',
  s6: 'The same task was opened again without a status change.',
  s7: 'You asked for a hand.',
};

export function stuckEvent(input) {
  if (!input || typeof input !== 'object') return null;
  if (Object.keys(input).some(key => !ALLOWED.has(key))) return null;
  if (!TYPES.has(input.type) || !Number.isFinite(input.t)) return null;
  if (typeof input.app !== 'string' || input.app.length > 40) return null;
  if (input.ref != null && (typeof input.ref !== 'string' || input.ref.length > 40 || /\s/.test(input.ref))) return null;
  return { type: input.type, t: input.t, app: input.app, ...(input.ref ? { ref: input.ref } : {}) };
}

export function trimWindow(events, now, windowMs = 600_000) {
  return events.filter(event => now - event.t <= windowMs && now - event.t >= 0);
}

export function detectStuck(events, options = {}) {
  const sensitivity = options.sensitivity === 'balanced' ? 'balanced' : options.sensitivity === 'off' ? 'off' : 'gentle';
  if (options.enabled !== true || options.blocked) return null;
  if (['attendance', 'reset', 'affect'].includes(options.app)) return null;
  const now = options.now;
  if (!Number.isFinite(now)) return null;
  if (options.focusRemainingMs != null && options.focusRemainingMs > 0 && options.focusRemainingMs <= 120_000 && options.focusRunning) return null;
  if (options.notNowUntil && now < options.notNowUntil) return null;
  if ((options.offersToday || 0) >= 4) return null;
  const gap = sensitivity === 'balanced' ? 12 * 60_000 : 20 * 60_000;
  if (options.lastOfferAt && now - options.lastOfferAt < gap) return null;
  if (sensitivity === 'off') return null;
  const burst = trimWindow(events, now).some(event => now - event.t < 4000 && ['insert', 'delete', 'undo', 'dwell-cancel'].includes(event.type));
  if (burst) return null;
  const limits = THRESHOLDS[sensitivity];
  const backoff = options.backoff || {};
  const stopped = options.stopped || {};
  const signals = options.signals || {};
  const live = trimWindow(events, now);
  const resetAt = live.filter(event => event.type === 'reset').reduce((max, event) => Math.max(max, event.t), options.resetAt || -1);
  const windowed = live.filter(event => event.type !== 'reset' && event.t > resetAt);
  const order = [
    ['s2', signals.s2 !== false, () => churn(windowed, now, scale(limits, backoff.s2))],
    ['s3', signals.s3 !== false, () => friction(windowed, now, scale(limits, backoff.s3))],
    ['s4', signals.s4 !== false, () => pingpong(windowed, now, scale(limits, backoff.s4))],
    ['s1', signals.s1 !== false, () => stall(windowed, now, scale(limits, backoff.s1), options.app)],
    ['s5', signals.s5 !== false, () => reader(windowed, now, scale(limits, backoff.s5), options.app)],
    ['s6', signals.s6 !== false, () => tasks(windowed, now, scale(limits, backoff.s6))],
  ];
  for (const [id, on, test] of order) {
    if (!on || stopped[id]) continue;
    if (test()) return { signal: id, level: 1, why: WHY[id] };
  }
  return null;
}

export function selfReport() {
  return { signal: 's7', level: 2, why: WHY.s7 };
}

function scale(limits, factor = 1) {
  const multiplier = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return { ...limits, stallMs: limits.stallMs * multiplier, slowMs: limits.slowMs * multiplier, readerMs: limits.readerMs * multiplier, cancels: Math.ceil(limits.cancels * multiplier), switches: Math.ceil(limits.switches * multiplier), churnEvents: Math.ceil(limits.churnEvents * multiplier), taskOpens: Math.ceil(limits.taskOpens * multiplier) };
}

function stall(events, now, limits, app) {
  if (app !== 'write') return false;
  const inserts = events.filter(event => event.type === 'insert' && event.app === 'write');
  if (!inserts.length) return false;
  const last = inserts.at(-1).t;
  if (now - last < 4000) return false;
  return now - last >= limits.stallMs;
}

function churn(events, now, limits) {
  const recent = events.filter(event => now - event.t <= 120_000 && (event.type === 'insert' || event.type === 'delete' || event.type === 'undo'));
  if (recent.length < limits.churnEvents) return false;
  const deletes = recent.filter(event => event.type === 'delete' || event.type === 'undo').length;
  const inserts = recent.filter(event => event.type === 'insert').length;
  return deletes >= limits.churnRatio * Math.max(1, inserts);
}

function friction(events, now, limits) {
  const cancels = events.filter(event => event.type === 'dwell-cancel' && now - event.t <= limits.cancelMs);
  if (cancels.length >= limits.cancels) return true;
  const slows = events.filter(event => event.type === 'slow').sort((a, b) => a.t - b.t);
  if (!slows.length) return false;
  const last = slows.at(-1);
  return now - last.t >= limits.slowMs && last.ref !== 'end';
}

function pingpong(events, now, limits) {
  const recent = events.filter(event => now - event.t <= limits.switchMs);
  const switches = recent.filter(event => event.type === 'switch');
  if (switches.length < limits.switches) return false;
  const first = switches[0].t;
  return !recent.some(event => event.t >= first && ['insert', 'task-progress', 'focus'].includes(event.type));
}

function reader(events, now, limits, app) {
  if (app !== 'reader') return false;
  const pages = events.filter(event => event.type === 'reader');
  if (!pages.length) return false;
  const last = pages.at(-1);
  const same = pages.filter(event => event.ref === last.ref);
  if (same.length && now - same[0].t >= limits.readerMs && pages.at(-2)?.ref === last.ref) return true;
  if (now - last.t >= limits.readerMs && pages.every(event => event.ref === last.ref)) return true;
  const refs = pages.map(event => event.ref).filter(Boolean);
  if (refs.length < limits.readerJumps * 2) return false;
  const tail = refs.slice(-6);
  const pair = new Set(tail);
  return pair.size === 2 && tail.length >= limits.readerJumps * 2;
}

function tasks(events, now, limits) {
  const opens = events.filter(event => event.type === 'task');
  const byId = new Map();
  for (const event of opens) {
    const id = event.ref || '';
    if (!id) continue;
    const progressed = events.some(item => item.type === 'task-progress' && item.ref === id && item.t >= event.t);
    if (progressed) continue;
    byId.set(id, (byId.get(id) || 0) + 1);
  }
  return [...byId.values()].some(count => count >= limits.taskOpens) && Number.isFinite(now);
}

export function tenMinuteFocus(focus) {
  if (focus?.status === 'running') return { start: false, reason: 'running' };
  return { start: true, minutes: 10 };
}

export function askPayload({ question = '', paragraph = '', include = false } = {}) {
  const message = include && paragraph ? question + '\n\n' + paragraph : question;
  return { message, app: 'companion' };
}

export function normalTraces(now = 1_000_000) {
  return [
    { app: 'write', now: now + 20_000, events: [{ type: 'insert', t: now, app: 'write' }, { type: 'insert', t: now + 10_000, app: 'write' }] },
    { app: 'write', now: now + 30_000, events: [{ type: 'insert', t: now, app: 'write' }, { type: 'delete', t: now + 1000, app: 'write' }] },
    { app: 'write', now: now + 20_000, events: [{ type: 'switch', t: now, app: 'study' }, { type: 'insert', t: now + 5000, app: 'write' }, { type: 'switch', t: now + 8000, app: 'focus' }] },
    { app: 'reader', now: now + 60_000, events: [{ type: 'reader', t: now, app: 'reader', ref: '1' }] },
    { app: 'study', now: now + 10_000, events: [{ type: 'task', t: now, app: 'study', ref: 't1' }, { type: 'task-progress', t: now + 1000, app: 'study', ref: 't1' }] },
    { app: 'write', now: now + 20_000, events: [{ type: 'dwell-cancel', t: now, app: 'write' }, { type: 'dwell-cancel', t: now + 10_000, app: 'write' }] },
    { app: 'write', now: now + 10_000, events: [{ type: 'slow', t: now, app: 'write', ref: 'start' }] },
    { app: 'write', now: now + 51_000, events: [{ type: 'insert', t: now, app: 'write' }, { type: 'reset', t: now + 30_000, app: 'write' }, { type: 'insert', t: now + 31_000, app: 'write' }] },
    { app: 'study', now: now + 20_000, events: [0, 1, 2].map(item => ({ type: 'switch', t: now + item * 5000, app: 'study' })) },
    { app: 'write', now: now + 20_000, events: [{ type: 'focus', t: now, app: 'focus' }, { type: 'switch', t: now + 2000, app: 'write' }, { type: 'insert', t: now + 3000, app: 'write' }] },
  ];
}

export function stuckTraces(now = 1_000_000) {
  const churn = [];
  for (let index = 0; index < 16; index += 1) churn.push({ type: 'delete', t: now + index * 1000, app: 'write' });
  for (let index = 0; index < 4; index += 1) churn.push({ type: 'insert', t: now + 20_000 + index * 1000, app: 'write' });
  return [
    { app: 'write', now: now + 90_000, events: [{ type: 'insert', t: now, app: 'write' }] },
    { app: 'write', now: now + 30_000, events: churn },
    { app: 'write', now: now + 10_000, events: [0, 1, 2, 3].map(index => ({ type: 'dwell-cancel', t: now + index * 1000, app: 'write' })) },
    { app: 'write', now: now + 20_000, events: [{ type: 'slow', t: now, app: 'write', ref: 'start' }] },
    { app: 'write', now: now + 10_000, events: [0, 1, 2, 3, 4, 5].map(index => ({ type: 'switch', t: now + index * 1000, app: index % 2 ? 'study' : 'write' })) },
    { app: 'reader', now: now + 360_000, events: [{ type: 'reader', t: now, app: 'reader', ref: '2' }, { type: 'reader', t: now + 1000, app: 'reader', ref: '2' }] },
    { app: 'reader', now: now + 10_000, events: ['1', '2', '1', '2', '1', '2'].map((ref, index) => ({ type: 'reader', t: now + index * 1000, app: 'reader', ref })) },
    { app: 'study', now: now + 10_000, events: [0, 1, 2].map(index => ({ type: 'task', t: now + index * 1000, app: 'study', ref: 'task-a' })) },
    { app: 'write', now: now + 92_000, events: [{ type: 'insert', t: now, app: 'write' }, { type: 'insert', t: now + 2000, app: 'write' }] },
    { app: 'camera', now: now + 12_000, events: [0, 1, 2, 3, 4].map(index => ({ type: 'dwell-cancel', t: now + index * 2000, app: 'camera' })) },
  ];
}
