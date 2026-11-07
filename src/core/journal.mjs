import { campusOf } from './campus.mjs';
import { editDocument } from './workspace.mjs';

const MAX_SUBJECTS = 40;
const MAX_ENTRIES = 1500;
const KINDS = new Set(['draft', 'file', 'lab', 'assignment', 'focus', 'card']);
const nameOf = value => typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').slice(0, 80) : '';
const textOf = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const comparison = value => String(value ?? '').normalize('NFKC').trim().replace(/[\s\p{Dash_Punctuation}]+/gu, ' ').trim().toLowerCase();
const idIsValid = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const pageIsValid = page => Number.isSafeInteger(page) && page > 0 && page <= 100_000;
const targetKey = (kind, id) => JSON.stringify([kind, id]);

export function journalEntryId({ subjectId, kind, targetId }) {
  return JSON.stringify([subjectId, kind, targetId]);
}

function validBookmark(kind, bookmark) {
  if (kind === 'file' && pageIsValid(bookmark?.page)) return { page: bookmark.page };
  if (kind === 'draft' && nonnegative(bookmark?.revision) && nonnegative(bookmark.start) &&
      nonnegative(bookmark.end) && bookmark.start <= bookmark.end && bookmark.end <= 200_000) {
    return { revision: bookmark.revision, start: bookmark.start, end: bookmark.end };
  }
  return null;
}

function cleanEntry(entry, subjects) {
  if (!entry || !subjects.has(entry.subjectId) || !KINDS.has(entry.kind) || !idIsValid(entry.targetId)) return null;
  const { subjectId, kind, targetId } = entry;
  return {
    id: journalEntryId(entry), subjectId, kind, targetId,
    title: textOf(entry.title, 180) || 'Untitled item',
    at: nonnegative(entry.at) ? entry.at : 0,
    bookmark: validBookmark(kind, entry.bookmark),
    detail: textOf(entry.detail, 160),
  };
}

export function normalizeJournal(value) {
  const result = { id: 'journal', schema: 1, activeSubjectId: null, subjects: [], entries: [] };
  if (value?.schema !== 1) return result;
  const ids = new Set();
  const names = new Set();
  for (const subject of (Array.isArray(value.subjects) ? value.subjects : []).slice(0, MAX_SUBJECTS)) {
    const name = nameOf(subject?.name);
    const key = comparison(name);
    if (!name || !idIsValid(subject?.id) || ids.has(subject.id) || names.has(key)) continue;
    ids.add(subject.id);
    names.add(key);
    result.subjects.push({ id: subject.id, name });
  }
  if (ids.has(value.activeSubjectId)) result.activeSubjectId = value.activeSubjectId;
  const seen = new Set();
  for (const record of (Array.isArray(value.entries) ? value.entries : []).slice(0, MAX_ENTRIES)) {
    const entry = cleanEntry(record, ids);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    result.entries.push(entry);
  }
  return result;
}

export function journalSubjectNamed(journal, name) {
  const key = comparison(name);
  return journal.subjects.find(subject => comparison(subject.name) === key);
}

function uniqueSubjectName(journal, name, id) {
  const cleaned = nameOf(name);
  if (!cleaned) throw new Error('Enter a subject name.');
  const existing = journalSubjectNamed(journal, cleaned);
  if (existing && existing.id !== id) throw new Error('That subject already exists.');
  return cleaned;
}

export function journalReducer(journal, action, at = Date.now()) {
  switch (action.type) {
    case 'create-subject': {
      const { id, name } = action.subject;
      if (journal.subjects.length >= MAX_SUBJECTS) throw new Error('The subject list is full.');
      if (!idIsValid(id) || journal.subjects.some(subject => subject.id === id)) throw new Error('The subject could not be created.');
      const subject = { id, name: uniqueSubjectName(journal, name, id) };
      return { ...journal, activeSubjectId: id, subjects: [...journal.subjects, subject] };
    }
    case 'rename-subject': {
      if (!journal.subjects.some(subject => subject.id === action.id)) return journal;
      const name = uniqueSubjectName(journal, action.name, action.id);
      return { ...journal, subjects: journal.subjects.map(subject => subject.id === action.id ? { ...subject, name } : subject) };
    }
    case 'select-subject':
      if (action.id !== null && !journal.subjects.some(subject => subject.id === action.id)) return journal;
      return journal.activeSubjectId === action.id ? journal : { ...journal, activeSubjectId: action.id };
    case 'save-entry': {
      const entry = cleanEntry({ ...action.entry, at }, new Set(journal.subjects.map(subject => subject.id)));
      if (!entry) throw new Error('Choose a subject and an available item.');
      const others = journal.entries.filter(item => item.id !== entry.id);
      if (others.length >= MAX_ENTRIES) throw new Error('The Journal is full. Remove an older link before saving another.');
      return { ...journal, entries: [entry, ...others] };
    }
    case 'remove-entry':
      return { ...journal, entries: journal.entries.filter(entry => entry.id !== action.id) };
    default:
      return journal;
  }
}

export function draftBookmark(draft) {
  return validBookmark('draft', { revision: draft.revision, start: draft.selectionStart, end: draft.selectionEnd });
}

export function applyDraftBookmark(state, entry) {
  const draft = state.drafts.find(item => item.id === entry.targetId);
  if (!draft) return state;
  const active = { ...state, activeDraftId: draft.id };
  const bookmark = entry.bookmark;
  return bookmark?.revision === draft.revision
    ? editDocument(active, { type: 'select', start: bookmark.start, end: bookmark.end })
    : active;
}

export function journalCatalog(state, documents) {
  const catalog = new Map();
  const add = (kind, item, title, text, bookmark = null) => {
    if (!idIsValid(item?.id) || typeof title !== 'string') return;
    catalog.set(targetKey(kind, item.id), {
      kind, targetId: item.id, title: title.trim() || 'Untitled item', text, bookmark,
    });
  };
  for (const draft of state.drafts) add('draft', draft, draft.title, draft.body, draftBookmark(draft));
  for (const file of documents) add('file', file, file.name, file.format);
  for (const card of Array.isArray(state.tools?.cards) ? state.tools.cards : []) {
    if (card) add('card', card, card.front, card.back);
  }
  for (const lab of Array.isArray(state.tools?.labEntries) ? state.tools.labEntries : []) {
    if (lab) add('lab', lab, lab.title, [lab.question, lab.method, lab.observations, lab.conclusion].filter(Boolean).join(' '));
  }
  for (const task of campusOf(state).assignments) {
    if (task) add('assignment', task, task.title, [task.subject, task.instructions].filter(Boolean).join(' '));
  }
  return catalog;
}

export function searchJournal(journal, catalog, { subjectId, kind, query } = {}) {
  const terms = comparison(textOf(query, 160)).split(' ').filter(Boolean);
  return journal.entries
    .filter(entry => (!subjectId || entry.subjectId === subjectId) && (!kind || entry.kind === kind))
    .flatMap(entry => {
      const target = catalog.get(targetKey(entry.kind, entry.targetId));
      const title = target?.title || entry.title;
      if (terms.length) {
        const subject = journal.subjects.find(item => item.id === entry.subjectId)?.name;
        const text = comparison([title, entry.detail, subject, target?.text].join(' '));
        if (!terms.every(term => text.includes(term))) return [];
      }
      return [{ ...entry, title, available: entry.kind === 'focus' || Boolean(target) }];
    })
    .sort((a, b) => b.at - a.at);
}
