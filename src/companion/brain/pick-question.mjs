import en from '../questions/en.json' with { type: 'json' };
import hi from '../questions/hi.json' with { type: 'json' };
import or from '../questions/or.json' with { type: 'json' };

const banks = { en, hi, or };
export const QUESTION_MOMENTS = ['start-of-day', 'before-focus', 'after-focus', 'stuck-light', 'end-of-day', 'proud-moment'];

export function questionBank(language) {
  return banks[language] || en;
}

export function pickQuestion(language, moment, seed = '') {
  const list = questionBank(language).filter(item => item.moment === moment);
  if (!list.length) return null;
  let hash = 0;
  const key = `${seed}:${moment}`;
  for (let index = 0; index < key.length; index += 1) hash = (hash + key.charCodeAt(index) * (index + 1)) % 997;
  const chosen = list[hash % list.length];
  return { id: chosen.id, moment: chosen.moment, text: chosen.text, quick: chosen.quick.slice(0, 3), source: 'person' };
}
