import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBackup, readBackup } from '../src/core/backup.mjs';
import { createInitialState } from '../src/core/workspace.mjs';

const subject = { id: 'history', name: 'History' };
const fixture = () => {
  const workspace = createInitialState();
  workspace.drafts[0].citation = { type: 'file', id: 'paper', title: 'paper.txt' };
  workspace.drafts[0].selectionStart = 2;
  workspace.drafts[0].selectionEnd = 5;
  return {
    workspace,
    journal: { id: 'journal', schema: 1, activeSubjectId: subject.id, subjects: [subject],
      entries: [{ subjectId: subject.id, kind: 'draft', targetId: 'history', title: 'History draft', at: 5 }] },
    documents: [{ id: 'paper', name: 'paper.txt', format: 'txt', createdAt: 5, blob: new Blob(['Text source.'], { type: 'text/plain' }) }],
    recordings: [{ id: 'voice', title: 'Private recording', createdAt: 5, duration: 1000, blob: new Blob(['audio'], { type: 'audio/webm' }) }],
    wallpapers: [],
  };
};

test('a subject carries cited files, stable local references and the exact draft selection', async () => {
  const result = await readBackup(await buildBackup(fixture(), { subjectId: subject.id }));
  assert.equal(result.scope, 'subject');
  assert.equal(result.workspace.drafts[0].citation.id, 'paper');
  assert.deepEqual([result.workspace.drafts[0].selectionStart, result.workspace.drafts[0].selectionEnd], [2, 5]);
  assert.equal(await result.documents[0].blob.text(), 'Text source.');
  assert.equal(result.journal.activeSubjectId, subject.id);
  assert.deepEqual(result.recordings, []);
});

test('full exports include voice recordings only when explicitly requested', async () => {
  const input = fixture();
  assert.equal((await readBackup(await buildBackup(input))).recordings.length, 0);
  const included = await readBackup(await buildBackup(input, { includeRecordings: true }));
  assert.equal(included.recordings[0].title, 'Private recording');
  assert.equal(await included.recordings[0].blob.text(), 'audio');
});

test('full backups preserve saved typing shortcuts and subject exports omit them', async () => {
  const input = fixture();
  const shortcuts = [{ code: 'rsv', text: 'Review the science variables.' }];
  input.workspace.settings.typingShortcuts = shortcuts;
  const full = await readBackup(await buildBackup(input));
  const subjectOnly = await readBackup(await buildBackup(input, { subjectId: subject.id }));
  assert.deepEqual(full.workspace.settings.typingShortcuts, shortcuts);
  assert.equal(subjectOnly.workspace.settings.typingShortcuts, undefined);
});

test('damaged files are rejected before restore and an identical backup has a stable import ID', async () => {
  const text = await buildBackup(fixture());
  assert.equal((await readBackup(text)).id, (await readBackup(text)).id);
  const changed = JSON.parse(text);
  changed.data.documents[0].base64 = 'dGVzdA==';
  await assert.rejects(readBackup(JSON.stringify(changed)), /checksum/i);
  await assert.rejects(readBackup('{bad json'), /backup/i);
});
