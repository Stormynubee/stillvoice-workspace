import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDraftBookmark, journalCatalog, journalEntryId, journalReducer, journalSubjectNamed,
  normalizeJournal, searchJournal,
} from '../src/core/journal.mjs';

const subject = { id: 'history', name: 'History' };
const biology = { id: 'biology', name: 'Biology' };
const workspace = {
  activeDraftId: 'other',
  drafts: [
    { id: 'draft-1', title: 'Treaty notes', body: 'Opening sentence about the treaty.', revision: 2, selectionStart: 13, selectionEnd: 15 },
    { id: 'other', title: 'Private scratch', body: 'Only in another draft.', revision: 0, selectionStart: 0, selectionEnd: 0 },
  ],
  tools: { labEntries: [{ id: 'lab-1', title: 'Water trial', question: 'How much water?' }] },
  campus: { assignments: [{ id: 'school-1', title: 'Source analysis', subject: 'History', status: 'submitted' }] },
};
const documents = [{ id: 'file-1', name: 'Primary sources.pdf', format: 'pdf' }];
const addSubject = (current, value) => journalReducer(current, { type: 'create-subject', subject: value }, 10);
const save = (current, entry, at = 20) => journalReducer(current, { type: 'save-entry', entry }, at);
const entry = { subjectId: subject.id, kind: 'draft', targetId: 'draft-1', title: 'First title', bookmark: { revision: 2, start: 0, end: 7 } };

test('older profiles start with an empty Journal and keep subject names unique', () => {
  assert.deepEqual(normalizeJournal(undefined), { id: 'journal', schema: 1, activeSubjectId: null, subjects: [], entries: [] });
  const journal = addSubject(normalizeJournal(undefined), subject);
  assert.equal(journal.activeSubjectId, 'history');
  assert.equal(journalSubjectNamed(journal, '  ＨＩＳＴＯＲＹ  ').id, 'history');
  assert.throws(() => addSubject(journal, { id: 'other', name: ' history ' }), /already exists/);
  assert.throws(() => journalReducer(journal, { type: 'rename-subject', id: 'history', name: ' ' }), /name/);
  assert.deepEqual(normalizeJournal({ schema: 1, subjects: [subject, { id: 'incomplete' }], activeSubjectId: 'removed' }).subjects.map(item => item.id), ['history']);
});

test('linked items have stable subject-specific identities and save newer positions', () => {
  const journal = addSubject(addSubject(normalizeJournal(undefined), subject), biology);
  const linked = save(save(journal, entry), { ...entry, subjectId: biology.id });
  const again = save(linked, { ...entry, bookmark: { revision: 2, start: 2, end: 4 } }, 30);
  assert.equal(again.entries.length, 2);
  assert.equal(again.entries[0].id, journalEntryId(entry));
  assert.deepEqual(again.entries[0].bookmark, { revision: 2, start: 2, end: 4 });
  const removed = journalReducer(again, { type: 'remove-entry', id: journalEntryId(entry) });
  assert.equal(removed.entries[0].subjectId, 'biology');
  assert.equal(workspace.drafts.length, 2);
});

test('search only matches saved items, reads live titles, and flags removed sources', () => {
  const journal = addSubject(normalizeJournal(undefined), subject);
  const saved = save(save(save(journal, entry), {
    subjectId: subject.id, kind: 'file', targetId: 'file-1', title: 'Old PDF name', bookmark: { page: 6 },
  }, 30), {
    subjectId: subject.id, kind: 'lab', targetId: 'removed', title: 'An old experiment',
  }, 40);
  const catalog = journalCatalog(workspace, documents);
  assert.equal(searchJournal(saved, catalog, { query: 'treaty' })[0].title, 'Treaty notes');
  assert.equal(searchJournal(saved, catalog, { query: 'opening sentence' }).length, 1);
  assert.equal(searchJournal(saved, catalog, { query: 'private scratch' }).length, 0);
  assert.equal(searchJournal(saved, catalog, { query: 'primary sources', kind: 'file' })[0].bookmark.page, 6);
  assert.equal(searchJournal(saved, catalog, { query: 'old experiment' })[0].available, false);
  assert.equal(searchJournal(saved, catalog, { subjectId: biology.id }).length, 0);
});

test('Resume restores a saved draft range and preserves newer edits or a new revision', () => {
  const original = workspace.drafts[0];
  const resumed = applyDraftBookmark(workspace, entry);
  assert.equal(resumed.activeDraftId, 'draft-1');
  assert.deepEqual([resumed.drafts[0].selectionStart, resumed.drafts[0].selectionEnd], [0, 7]);
  assert.equal(resumed.drafts[0].body, original.body);
  const edited = { ...workspace, drafts: [{ ...original, revision: 3 }, workspace.drafts[1]] };
  assert.equal(applyDraftBookmark(edited, entry).drafts[0].selectionStart, 13);
  assert.equal(applyDraftBookmark(workspace, { ...entry, targetId: 'missing' }), workspace);
});
