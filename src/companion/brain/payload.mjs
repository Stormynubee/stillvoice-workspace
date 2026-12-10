const DIAGNOSIS = /\b(depress(ed|ion)|anxious|anxiety|adhd|diagnos\w*|disorder|symptom|therap\w*|suicid\w*|self-harm)\b|अवसाद|निदान|आत्महत्या|ଅବସାଦ|ଆତ୍ମହତ୍ୟା/iu;
const HUMAN_CLAIM = /\b(i am a human|i'm a human|i am a real person|i'm a real person)\b/i;

export function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

export function buildChatPayload(input = {}) {
  const profile = input.profile && typeof input.profile === 'object' ? input.profile : {};
  const memories = Array.isArray(input.memories) ? input.memories : [];
  const turns = Array.isArray(input.turns) ? input.turns : [];
  return {
    companion: {
      form: text(profile.form, 40),
      species: text(profile.species, 40),
      name: text(profile.name, 40),
    },
    nickname: text(input.nickname, 40),
    app: text(input.appName, 40),
    message: text(input.message, 800),
    memories: memories.filter(item => item && item.aiOk === true && typeof item.text === 'string').slice(0, 5).map(item => item.text.slice(0, 180)),
    turns: turns.slice(-6).map(turn => ({
      role: turn?.role === 'assistant' ? 'assistant' : 'user',
      content: text(turn?.content, 800),
    })),
  };
}

export function formAddendum(form) {
  if (form === 'younger-self') return 'You are the student a little earlier in life. Speak with curiosity and kindness, ask gentle questions, never blame.';
  if (form === 'pet') return 'You are a lakeshore creature. Speak simply, notice small things.';
  return 'You are a quiet study companion.';
}

export function postCheck(text, maxWords = 80) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw || DIAGNOSIS.test(raw) || HUMAN_CLAIM.test(raw)) return { ok: false };
  const words = raw.split(' ').filter(Boolean);
  return { ok: true, text: words.slice(0, Math.max(1, maxWords)).join(' ') };
}

export function splitRemember(text) {
  const lines = String(text || '').split('\n');
  const marker = lines.findIndex(line => /^REMEMBER:/i.test(line.trim()));
  if (marker < 0) return { text: String(text || '').trim(), proposal: '' };
  const proposal = lines[marker].replace(/^REMEMBER:\s*/i, '').trim();
  const spoken = lines.filter((_, index) => index !== marker).join('\n').trim();
  return { text: spoken, proposal: /^none$/i.test(proposal) ? '' : proposal.slice(0, 180) };
}

export function redactSecrets(value, secrets = []) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) text = text.split(secret).join('[redacted]');
  }
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[redacted]')
    .replace(/x-goog-api-key"?:\s*"[^"]+"/gi, 'x-goog-api-key":"[redacted]"')
    .slice(0, 500);
}

function text(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
