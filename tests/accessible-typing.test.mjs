import assert from 'node:assert/strict';
import test from 'node:test';
import { scanDelay, createActivationGate, suggestWords, completeWord, practiceResult } from '../src/core/accessible-typing.mjs';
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
