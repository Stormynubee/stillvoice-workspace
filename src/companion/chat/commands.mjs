import { buildChatPayload } from '../brain/payload.mjs';
import { SPECIES } from '../schema.mjs';

const HOUR = 60 * 60_000;
const QUIET = new Set(['pet', 'breathe', 'toomuch', 'quiet', 'stuck', 'nudges']);

export const COMPANION_HELP = [
  'Companion:',
  '• `pet` shows the companion. `pet <message>` gets a short reply.',
  '• `breathe sigh|box|lake|exhale` shows calm steps. `breathe wim` stays on the PC.',
  '• `toomuch` is a short grounding card. `quiet` turns on Low-stim on the PC, with undo.',
  '• `stuck` offers up to 3 Study Bridge choices. `nudges on` or `nudges off` after Focus.',
].join('\n');

const STEPS = {
  sigh: 'Breathe in through your nose. Sip in a little more. Breathe out slowly.',
  box: 'Breathe in for 4, hold for 4, out for 4, hold for 4.',
  lake: 'Breathe in for 5. Breathe out for 5.',
  exhale: 'Breathe in for 4. Breathe out for 6.',
};

const STUCK = ['Open Study', 'Start a 10-minute focus timer', 'Open Focus'];

export const COMPANION_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAANElEQVR4nGP8z8Dwn4EIwDiqgGEQ1kA0gA4gnoH4DyR/QPIHJP9A8gckf0DyByR/QPIHAJ8EBgbm1g0nAAAAAElFTkSuQmCC';

export function phoneCompanionView(status) {
  const source = status && typeof status === 'object' ? status : {};
  const younger = source.youngerSelf && typeof source.youngerSelf === 'object' ? {
    hair: clip(source.youngerSelf.hair, 24),
    skin: clip(source.youngerSelf.skin, 24),
    shirt: clip(source.youngerSelf.shirt, 24),
  } : null;
  return {
    name: typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 40) : 'Companion',
    form: source.form === 'younger-self' ? 'younger-self' : 'pet',
    species: SPECIES.includes(source.species) ? source.species : '',
    youngerSelf: younger,
    palette: typeof source.palette === 'string' ? source.palette.slice(0, 24) : 'dusk',
    growth: Array.isArray(source.growth) ? source.growth.map(item => item?.id || item).filter(id => typeof id === 'string').slice(0, 8) : [],
    language: source.language === 'hi' || source.language === 'or' ? source.language : 'en',
    voice: source.voice === 'off' ? 'off' : 'on',
  };
}

export function queueOffline(item, now, queuedAt) {
  if (!Number.isFinite(queuedAt) || now - queuedAt > 10 * 60_000) return { expired: true };
  return { queued: item, expiresAt: queuedAt + 10 * 60_000 };
}

export function voiceAddressed(text) {
  const body = String(text || '').trim().replace(/^[!/]\s*/, '');
  const head = body.split(/\s+/)[0]?.toLowerCase();
  return QUIET.has(head);
}

export function companionChatCommand(text, { prefix = '!', group = false, at = 0, recent = [], pauseUntil = 0 } = {}) {
  if (group) return { handled: true, text: 'Companion commands stay in a private chat.', recent };
  if (typeof text !== 'string') return null;
  const body = text.trim();
  const mark = prefix === '/' ? '/' : '!';
  if (!body.toLowerCase().startsWith(mark)) return null;
  const rest = body.slice(mark.length).trim();
  const [head, ...tail] = rest.split(/\s+/);
  const name = (head || '').toLowerCase();
  if (!QUIET.has(name)) return null;
  const stamps = recent.filter(stamp => at - stamp < HOUR);
  if (pauseUntil && at < pauseUntil) return { handled: true, text: 'Companion commands are paused for a while.', recent: stamps, backoff: true };
  if (stamps.length >= 20) return { handled: true, text: 'Companion commands are paused for a while.', recent: stamps };
  const next = [...stamps, at];
  return { handled: true, recent: next, ...reply(name, tail.join(' '), at, mark) };
}

function reply(name, argument, at, mark) {
  if (name === 'pet' && !argument) return { text: 'Hello. I am here beside your study.', card: true };
  if (name === 'pet') return { text: scriptedReply(argument), kind: 'reply', message: argument };
  if (name === 'breathe') {
    if (argument.toLowerCase() === 'wim') return { text: 'Energise breathing is only on the PC, sitting down.' };
    const key = argument.toLowerCase();
    return { text: STEPS[key] || STEPS.sigh, kind: 'breathe', pattern: STEPS[key] ? key : 'sigh' };
  }
  if (name === 'toomuch') return { text: `Find one thing you can see. Find one sound. Let your shoulders drop.\nReply ${mark}quiet to quiet your PC.` };
  if (name === 'quiet') return { text: `Low-stim is on for the PC. Reply ${mark}undo to turn it off.`, op: 'low-stim', on: true };
  if (name === 'stuck') return { text: STUCK.map((line, index) => `${index + 1}. ${line}`).join('\n'), options: 3, commands: STUCK };
  const on = argument.toLowerCase() !== 'off';
  const hour = new Date(at).getHours();
  const night = hour >= 21 || hour < 7;
  return { text: on ? (night ? 'Nudges stay quiet overnight.' : 'I will send one note when Focus ends.') : 'Nudges are off.', nudges: on, night };
}

export function scriptedReply(message) {
  const text = String(message || '').trim().slice(0, 240);
  return text ? 'I heard you. That can be enough for now.' : 'I am here.';
}

export function companionAiReply({ message, ai = false, unsafe = false, modelText = '' }) {
  if (unsafe) return { text: 'You deserve support from a person right now. Tele-MANAS 14416. Emergency 112.', saved: false, ai: false };
  if (!ai) return { text: scriptedReply(message), ai: false };
  const clean = String(modelText).replace(/\{[^}]*\}/g, '').replace(/\baction\b\s*:/gi, '').slice(0, 400);
  return { text: clean.trim() || scriptedReply(message), ai: true, actions: 0 };
}

export function messagingPayload(input = {}) {
  const payload = buildChatPayload({ ...input, memories: [] });
  payload.memories = [];
  payload.turns = (payload.turns || []).slice(-4);
  return payload;
}

export function nudgeAllowed({ enabled, sentToday, at, dnd = false }) {
  const hour = new Date(at).getHours();
  if (!enabled || dnd || sentToday >= 6 || hour >= 21 || hour < 7) return false;
  return true;
}

function clip(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}
