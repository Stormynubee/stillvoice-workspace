const languages = ['en', 'hi', 'or'];
const letters = {
  en: /[A-Za-z]/,
  hi: /\p{Script=Devanagari}/u,
  or: /\p{Script=Oriya}/u,
};
export const starterPhrases = {
  en: [
    'I need a moment to finish this sentence.', 'Can you help me with this question?',
    'I am ready to read my notes. I would like to take a short break.',
    'Please give me more time. Thank you for your help. I feel better now.',
    'The next lesson is about history and science. I can write a draft today.',
  ],
  hi: ['मुझे थोड़ा समय चाहिए। क्या आप मेरी मदद कर सकते हैं?', 'मैं आज पाठ पढ़ना चाहता हूँ। मुझे थोड़ा आराम चाहिए।', 'यह मेरा उत्तर है। मैं लिखने के लिए तैयार हूँ।'],
  or: ['ମୋତେ ଟିକେ ସମୟ ଦରକାର। ଦୟାକରି ସାହାଯ୍ୟ କରନ୍ତୁ।', 'ମୁଁ ପଢ଼ିବାକୁ ପ୍ରସ୍ତୁତ। ମୋତେ ଟିକେ ବିରତି ଦରକାର।', 'ଏହା ମୋର ଉତ୍ତର। ମୁଁ ଆଜି ଲେଖିବି।'],
};
const word = /[\p{L}\p{M}\u200c\u200d]+/gu;
const wordEnd = /[\p{L}\p{M}\u200c\u200d]+$/u;
const wordStart = /^[\p{L}\p{M}\u200c\u200d]+/u;
const abbreviationEnd = /[\p{L}\p{M}\p{N}\u200c\u200d]+$/u;
const abbreviationStart = /^[\p{L}\p{M}\p{N}\u200c\u200d]/u;
const abbreviation = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200c\u200d]{0,19}$/u;
export const MAX_TYPING_SHORTCUTS = 24;
export const MAX_SHORTCUT_TEXT = 400;

export const typingLanguage = value => languages.includes(value) ? value : 'en';
export const typingLayout = value => ['full', 'scan'].includes(value) ? value : 'grouped';

export function typingShortcut(code, text) {
  if (typeof code !== 'string' || typeof text !== 'string') return null;
  const key = code.trim().toLowerCase().normalize('NFC');
  const expansion = text.trim();
  if (!abbreviation.test(key) || !expansion || expansion.length > MAX_SHORTCUT_TEXT) return null;
  return { code: key, text: expansion };
}

export function normalizeTypingShortcuts(value) {
  const entries = new Map();
  if (!Array.isArray(value)) return [];
  for (const entry of value.slice(0, MAX_TYPING_SHORTCUTS)) {
    const shortcut = typingShortcut(entry?.code, entry?.text);
    if (shortcut && !entries.has(shortcut.code)) entries.set(shortcut.code, shortcut);
  }
  return [...entries.values()];
}

export function typingShortcutAtCaret(draft, shortcuts) {
  if (!draft || draft.selectionStart !== draft.selectionEnd || !shortcuts.length) return null;
  const end = draft.selectionEnd;
  if (abbreviationStart.test(draft.body.slice(end, end + 2))) return null;
  const left = draft.body.slice(Math.max(0, end - 80), end);
  const word = abbreviationEnd.exec(left)?.[0];
  if (!word || (word.length === left.length && end > left.length)) return null;
  const code = word.toLowerCase().normalize('NFC');
  const shortcut = shortcuts.find(item => item.code === code);
  return shortcut ? { ...shortcut, start: end - word.length, end, target: {
    id: draft.id, revision: draft.revision, selectionStart: end, selectionEnd: end,
  } } : null;
}

export function scanDelay(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(450, Math.min(2200, n)) : 900;
}

export function createActivationGate() {
  let last = -Infinity;
  return {
    reset() { last = -Infinity; },
    accept(now) {
      if (now - last < 330) return false;
      last = now;
      return true;
    },
  };
}

function tokens(text) {
  return text.match(word) ?? [];
}

export function suggestWords(draft, memory, language) {
  if (!draft || draft.selectionStart !== draft.selectionEnd) return [];
  const lang = typingLanguage(language);
  const position = draft.selectionStart;
  const left = draft.body.slice(Math.max(0, position - 180), position);
  const prefix = (wordEnd.exec(left)?.[0] ?? '').toLowerCase();
  const previous = tokens(left.slice(0, left.length - prefix.length)).at(-1)?.toLowerCase();
  const dictionary = new Map();
  function read(text, weight) {
    let last;
    for (const token of tokens(text)) {
      const lower = token.toLowerCase();
      if (!letters[lang].test(token) || token.length > 30) { last = undefined; continue; }
      if (lower.startsWith(prefix) && lower !== prefix) {
        const entry = dictionary.get(lower) ?? { weight: 0, token };
        entry.weight += weight * (last === previous && last ? 8 : 1);
        dictionary.set(lower, entry);
      }
      last = lower;
    }
  }
  for (const text of starterPhrases[lang]) read(text, 1);
  for (const text of memory.slice(0, 6)) read(text.slice(-4000), 3);
  return [...dictionary.values()].sort((a, b) => b.weight - a.weight || a.token.length - b.token.length).slice(0, 4).map(entry => entry.token);
}

export function completeWord(draft, value, language) {
  if (!draft || draft.selectionStart !== draft.selectionEnd) return null;
  const caret = draft.selectionStart;
  const left = draft.body.slice(0, caret);
  const right = draft.body.slice(caret);
  const current = wordEnd.exec(left)?.[0] ?? '';
  const tail = wordStart.exec(right)?.[0] ?? '';
  const end = right.slice(tail.length);
  const cap = typingLanguage(language) === 'en' && /^[A-Z]/.test(current);
  const completion = cap ? value[0].toUpperCase() + value.slice(1) : value;
  const space = !end || !/^[\s,.!?;:।…)]/.test(end) ? ' ' : '';
  const start = left.length - current.length + completion.length + space.length;
  return { type: 'replace', body: left.slice(0, left.length - current.length) + completion + space + end, start, end: start };
}

export function practiceResult(target, attempt, elapsed) {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const parts = value => [...segmenter.segment(value.slice(0, 500).normalize('NFC'))].map(item => item.segment);
  const goal = parts(target);
  const typed = parts(attempt);
  let row = Array.from({ length: goal.length + 1 }, (_, i) => i);
  typed.forEach((key, index) => {
    const next = [index + 1];
    goal.forEach((letter, position) => {
      next.push(Math.min(row[position + 1] + 1, next[position] + 1, row[position] + (letter === key ? 0 : 1)));
    });
    row = next;
  });
  const errors = row.at(-1);
  const accuracy = Math.round(100 * (1 - errors / Math.max(1, goal.length, typed.length)));
  const minutes = Math.max(1000, elapsed) / 60_000;
  return { accuracy, wpm: Math.round((typed.length / 5 / minutes) * 10) / 10, errors };
}
