import { safetyMatch } from '../safety/check.mjs';
import { companionAiReply, messagingPayload, scriptedReply } from './commands.mjs';

const CARD = 'You deserve support from a person right now. Tele-MANAS 14416. Emergency 112.';

export async function companionPetReply({ message, ai = false, ask, turns = [], profile } = {}) {
  if (!ai) return { text: scriptedReply(message), turns, saved: false };
  if (safetyMatch(message)) return { text: CARD, turns, saved: false, ai: false };
  const payload = messagingPayload({ message, turns: turns.slice(-4), profile, memories: [] });
  let modelText = '';
  try {
    const answered = typeof ask === 'function' ? await ask(payload) : '';
    modelText = typeof answered === 'string' ? answered : '';
  } catch { modelText = ''; }
  const reply = companionAiReply({ message, ai: true, modelText });
  const next = [...turns.slice(-3), { role: 'user', content: String(message || '').slice(0, 240) }, { role: 'assistant', content: reply.text }].slice(-4);
  return { text: `AI reply\n${reply.text}`, turns: next, payload, actions: 0 };
}
