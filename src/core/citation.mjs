import { newDraft } from './workspace.mjs';

export const MAX_PASSAGE_LENGTH = 1500;

export function citationOf(value) {
  if (!value || typeof value.id !== 'string' || !value.id.length || value.id.length > 128 ||
      typeof value.title !== 'string' || !value.title.trim()) return null;
  const { type, id } = value;
  const title = value.title.trim().slice(0, 255);
  if (type === 'file') {
    if (value.page === undefined) return { type, id, title };
    if (!Number.isSafeInteger(value.page) || value.page < 1 || value.page > 100_000) return null;
    return { type, id, title, page: value.page };
  }
  if (type === 'draft' && Number.isSafeInteger(value.revision) && value.revision >= 0) {
    return { type, id, title, revision: value.revision };
  }
  return null;
}

export function readerSourceFor(citation, liveRevision) {
  const source = citationOf(citation);
  if (!source) return null;
  const { type, id } = source;
  if (type === 'draft' && source.revision !== liveRevision) {
    return { type, id, notice: 'This draft has changed since the passage was saved. You are viewing the current text.' };
  }
  return source.page === undefined ? { type, id } : { type, id, page: source.page };
}

export function passageIn(text, passage) {
  const flatten = value => value.normalize('NFC').replace(/\s+/gu, ' ').trim();
  const quote = flatten(passage);
  return Boolean(quote) && flatten(text).includes(quote);
}

export function createCitedItem(state, input) {
  const citation = citationOf(input.citation);
  const excerpt = input.excerpt?.trim();
  const title = input.title?.trim();
  if (!citation) throw new Error('This reading source is unavailable.');
  if (!excerpt || excerpt.length > MAX_PASSAGE_LENGTH) throw new Error('Enter a passage of up to 1,500 characters.');
  if (!title) throw new Error('Enter a title or question.');
  if (input.kind === 'card') {
    const cards = Array.isArray(state.tools?.cards) ? state.tools.cards : [];
    if (cards.length >= 200) throw new Error('The workspace already contains 200 flashcards.');
    const card = { id: crypto.randomUUID(), front: title.slice(0, 500), back: excerpt, citation };
    return { ...state, tools: { ...state.tools, cards: [...cards, card], activeCardId: card.id } };
  }
  if (input.kind !== 'note') throw new Error('Choose a note or flashcard.');
  const result = newDraft(state, title.slice(0, 100));
  const body = [excerpt, input.annotation?.trim().slice(0, 4000)].filter(Boolean).join('\n\n');
  return { ...result, drafts: result.drafts.map(draft => draft.id === result.activeDraftId
    ? { ...draft, body, citation } : draft) };
}
