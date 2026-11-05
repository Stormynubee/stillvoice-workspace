import assert from 'node:assert/strict';
import test from 'node:test';
import { citationOf, createCitedItem, readerSourceFor } from '../src/core/citation.mjs';
import { createInitialState, draftOf } from '../src/core/workspace.mjs';

const source = { type: 'file', id: 'history-pdf', title: 'History.pdf', page: 2 };
const excerpt = 'The treaty was signed.';

test('a note stores its own text and links back to the precise local page', () => {
  const current = createInitialState();
  const next = createCitedItem(current, { kind: 'note', citation: source, excerpt, title: 'Treaty date', annotation: 'Look up the date.' });
  assert.equal(next.drafts.length, current.drafts.length + 1);
  assert.equal(draftOf(next).body, excerpt + '\n\nLook up the date.');
  assert.deepEqual(draftOf(next).citation, source);
  assert.deepEqual(readerSourceFor(source), { type: 'file', id: 'history-pdf', page: 2 });
  assert.equal(current.drafts[0].citation, undefined);
});

test('a card stores a bounded reviewed passage and selects the saved card', () => {
  const next = createCitedItem(createInitialState(), { kind: 'card', citation: source, excerpt, title: 'What happened?' });
  const card = next.tools.cards[0];
  assert.equal(next.tools.activeCardId, card.id);
  assert.deepEqual({ front: card.front, back: card.back, citation: card.citation }, {
    front: 'What happened?', back: excerpt, citation: source,
  });
  const full = { ...next, tools: { cards: Array(200).fill(card) } };
  assert.throws(() => createCitedItem(full, { kind: 'card', citation: source, excerpt, title: 'Full?' }), /200/);
  assert.throws(() => createCitedItem(next, { kind: 'card', citation: source, excerpt: ' ', title: 'Missing?' }), /passage/i);
});

test('citations accept only local record identities and report draft revision changes', () => {
  assert.equal(citationOf({ type: 'url', id: 'https://example.test', title: 'External' }), null);
  assert.equal(citationOf({ ...source, page: 0 }), null);
  const draft = { type: 'draft', id: 'history', title: 'Original notes', revision: 2 };
  assert.deepEqual(readerSourceFor(draft, 2), { type: 'draft', id: 'history' });
  assert.match(readerSourceFor(draft, 3).notice, /changed/);
});
