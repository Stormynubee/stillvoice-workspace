import en from './lines/en.json' with { type: 'json' };
import hi from './lines/hi.json' with { type: 'json' };
import or from './lines/or.json' with { type: 'json' };

const packs = { en, hi, or };
const keys = ['greet', 'welcome-back', 'focus-start', 'focus-done', 'draft-saved', 'task-done', 'goodnight', 'here'];

export function linePack(language) {
  return packs[language] || en;
}

export function companionVoice(form) {
  return form === 'younger-self' ? 'younger' : 'pet';
}

export function companionLine(language, form, key, cue = 0) {
  const voice = companionVoice(form);
  const list = linePack(language)[voice]?.[key] || en[voice]?.[key] || [];
  if (!list.length) return '';
  return list[Math.abs(Number(cue) || 0) % list.length];
}

export function allCompanionLines() {
  return Object.entries(packs).flatMap(([language, pack]) =>
    ['pet', 'younger'].flatMap(voice => keys.flatMap(key =>
      (pack[voice]?.[key] || []).map(text => ({ language, voice, key, text })))));
}
