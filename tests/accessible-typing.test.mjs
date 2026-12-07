import assert from 'node:assert/strict';
import test from 'node:test';
import { scanDelay, createActivationGate, suggestWords, completeWord, practiceResult,
  normalizeTypingShortcuts, typingShortcutAtCaret } from '../src/core/accessible-typing.mjs';
import { createInitialState, draftOf, editDocument } from '../src/core/workspace.mjs';
import { keyboardLayouts } from '../src/camera/keyboard-layouts.mjs';

test('scan speed is bounded and repeated activation is debounced', () => {
  assert.equal(scanDelay('1200'), 1200);
  assert.equal(scanDelay(0), 450);
  assert.equal(scanDelay(NaN), 900);
  const gate = createActivationGate();
  assert.equal(gate.accept(10), true);
  assert.equal(gate.accept(120), false);
  assert.equal(gate.accept(410), true);
  gate.reset();
  assert.equal(gate.accept(420), true);
});

test('locally learned next words and multilingual completion honor the caret', () => {
  assert.equal(suggestWords({ body: 'read ', selectionStart: 5, selectionEnd: 5 }, ['Read slowly. Read slowly.'], 'en')[0], 'slowly');
  const draft = { body: 'मुझे स', selectionStart: 6, selectionEnd: 6 };
  assert.ok(suggestWords(draft, ['मुझे समय चाहिए।'], 'hi').includes('समय'));
  assert.deepEqual(suggestWords({ body: 'la', selectionStart: 0, selectionEnd: 1 }, [], 'en'), []);
});

test('completing a word replaces the surrounding fragment without consuming punctuation', () => {
  const action = completeWord({ body: 'Read sloxx, now.', selectionStart: 8, selectionEnd: 8 }, 'slowly', 'en');
  assert.deepEqual(action, { type: 'replace', body: 'Read slowly, now.', start: 11, end: 11 });
  assert.deepEqual(completeWord({ body: 'ne', selectionStart: 2, selectionEnd: 2 }, 'need', 'en'),
    { type: 'replace', body: 'need ', start: 5, end: 5 });
});

test('typing practice counts graphemes rather than combining code units', () => {
  assert.deepEqual(practiceResult('को', 'को', 60000), { accuracy: 100, wpm: 0.2, errors: 0 });
  assert.deepEqual(practiceResult('abc', 'abb', 60000), { accuracy: 67, wpm: 0.6, errors: 1 });
});

test('all supported keyboards include their own script and vowel marks', () => {
  assert.ok(keyboardLayouts.hi.groups.flatMap(group => group.keys).includes('्'));
  assert.ok(keyboardLayouts.or.groups.flatMap(group => group.keys).includes('ି'));
  assert.ok(keyboardLayouts.en.rows.flat().includes('w'));
});

test('saved shortcuts normalize, reject invalid content, and match an entire abbreviation', () => {
  const saved = normalizeTypingShortcuts([
    { code: ' RSV ', text: ' Review the science variables. ' },
    { code: 'rsv', text: 'Duplicate' },
    { code: 'କାମ', text: 'ମୁଁ ଆଜି ଲେଖିବି।' },
    { code: 'two words', text: 'Invalid code' },
    { code: 'over', text: 'a'.repeat(401) },
  ]);
  assert.deepEqual(saved, [
    { code: 'rsv', text: 'Review the science variables.' },
    { code: 'କାମ', text: 'ମୁଁ ଆଜି ଲେଖିବି।' },
  ]);
  const draft = { id: 'd', revision: 4, body: 'Check RSV, please.', selectionStart: 9, selectionEnd: 9 };
  assert.deepEqual(typingShortcutAtCaret(draft, saved), {
    ...saved[0], start: 6, end: 9, target: { id: 'd', revision: 4, selectionStart: 9, selectionEnd: 9 },
  });
  for (const other of [
    { body: 'Check prefixRSV', selectionStart: 15, selectionEnd: 15 },
    { body: 'Check RSVsuffix', selectionStart: 9, selectionEnd: 9 },
    { selectionStart: 6 },
  ]) assert.equal(typingShortcutAtCaret({ ...draft, ...other }, saved), null);
  assert.equal(typingShortcutAtCaret({ ...draft, body: 'କାମ', selectionStart: 3, selectionEnd: 3 }, saved)?.text, 'ମୁଁ ଆଜି ଲେଖିବି।');
});

test('reviewed text replaces only its captured range and undo restores the original abbreviation', () => {
  const state = editDocument(createInitialState(), { type: 'replace', body: 'Check RSV, please.', start: 9, end: 9 });
  const { start, end, target } = typingShortcutAtCaret(draftOf(state), [{ code: 'rsv', text: 'review variables' }]);
  const action = { type: 'replace-range', start, end, target, text: 'review the variables' };
  const expanded = editDocument(state, action);
  assert.equal(draftOf(expanded).body, 'Check review the variables, please.');
  assert.equal(draftOf(expanded).selectionStart, 26);
  assert.equal(draftOf(editDocument(expanded, { type: 'undo' })).body, 'Check RSV, please.');
  assert.equal(editDocument(expanded, action), expanded, 'cannot replay an accepted expansion');
  const moved = editDocument(state, { type: 'select', start: 0, end: 0 });
  assert.equal(editDocument(moved, action), moved, 'cannot replace text after the caret moves');
  assert.equal(editDocument(state, { ...action, end: 100 }), state, 'cannot replace beyond the captured draft');
});
