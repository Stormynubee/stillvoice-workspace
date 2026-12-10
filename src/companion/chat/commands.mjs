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

export function phoneCompanionView(status) {
  const source = status && typeof status === 'object' ? status : {};
  return {
    name: typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 40) : 'Companion',
    form: source.form === 'younger-self' ? 'younger-self' : 'pet',
    palette: typeof source.palette === 'string' ? source.palette : 'dusk',
    growth: Array.isArray(source.growth) ? source.growth.map(item => item?.id).filter(Boolean).slice(0, 8) : [],
    language: source.language === 'hi' || source.language === 'or' ? source.language : 'en',
  };
}

export function queueOffline(item, now, queuedAt) {
  if (!Number.isFinite(queuedAt) || now - queuedAt > 10 * 60_000) return { expired: true };
  return { queued: item, expiresAt: queuedAt + 10 * 60_000 };
}

export function companionChatCommand(text, { prefix = '!', group = false, at = 0, recent = [] } = {}) {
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
  if (stamps.length >= 20) return { handled: true, text: 'Companion commands are paused for a while.', recent: stamps };
  const next = [...stamps, at];
  return { handled: true, recent: next, ...reply(name, tail.join(' '), at) };
}

function reply(name, argument, at) {
  if (name === 'pet' && !argument) return { text: 'Hello. I am here beside your study.' };
  if (name === 'pet') return { text: scriptedReply(argument), kind: 'reply' };
  if (name === 'breathe') {
    if (argument.toLowerCase() === 'wim') return { text: 'Energise breathing is only on the PC, sitting down.' };
    const key = argument.toLowerCase();
    return { text: STEPS[key] || STEPS.sigh, kind: 'breathe' };
  }
  if (name === 'toomuch') return { text: 'Find one thing you can see. Find one sound. Let your shoulders drop.' };
  if (name === 'quiet') return { text: 'Low-stim is on for the PC. Reply undo quiet to turn it off.', undo: 'quiet' };
  if (name === 'stuck') return { text: 'Three choices: open Study, start a short focus, or take a calm breath.', options: 3 };
  const on = argument.toLowerCase() !== 'off';
  const hour = new Date(at).getHours();
  const night = hour >= 21 || hour < 7;
  return { text: on ? (night ? 'Nudges stay quiet overnight.' : 'I will send one note when Focus ends.') : 'Nudges are off.', nudges: on && !night };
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

export function nudgeAllowed({ enabled, sentToday, at }) {
  const hour = new Date(at).getHours();
  if (!enabled || sentToday >= 6 || hour >= 21 || hour < 7) return false;
  return true;
}
