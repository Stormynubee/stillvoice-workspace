import assert from 'node:assert/strict';
import test from 'node:test';
import { createNumberedNavigation } from '../src/core/voice-navigation.mjs';

test('a number belongs to the same announcement, view, and visible control', () => {
  const navigation = createNumberedNavigation();
  const read = { id: 'reader-next', label: 'Next page' };
  const next = { id: 'write', label: 'Write' };
  const visible = () => true;
  const announced = navigation.show('reader', [read, next]);
  const generation = navigation.generation;
  assert.deepEqual(announced.map(item => item.number), [1, 2]);
  assert.equal(navigation.take('write', generation, 1, visible), null);
  assert.equal(navigation.take('reader', generation, 0, visible), null);
  assert.equal(navigation.take('reader', generation, 1, () => false), null);
  assert.equal(navigation.take('reader', generation, 3, visible), null);
  assert.equal(navigation.take('reader', generation, 1, visible)?.id, read.id);
  assert.equal(navigation.take('reader', generation, 1, visible), null);
});

test('numbering is capped and republishing invalidates an in-flight selection', () => {
  const navigation = createNumberedNavigation();
  const buttons = Array.from({ length: 40 }, (_, id) => ({ id: String(id), label: 'Button ' + id }));
  assert.equal(navigation.show('study', buttons).length, 24);
  const old = navigation.generation;
  navigation.show('study', buttons.slice(2));
  assert.equal(navigation.take('study', old, 1, () => true), null);
  assert.equal(navigation.take('study', navigation.generation, 1, () => true)?.id, '2');
});
