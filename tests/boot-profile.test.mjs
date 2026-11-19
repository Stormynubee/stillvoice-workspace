import assert from 'node:assert/strict';
import test from 'node:test';
import { bootProfile } from '../src/core/boot-profile.mjs';

test('starting moods adapt Study without replacing an app the user was working in', () => {
  assert.equal(bootProfile('focused', 'study').app, 'focus');
  assert.equal(bootProfile('overwhelmed', 'study').app, 'stillvoice');
  assert.equal(bootProfile('focused', 'write').app, 'write');
  assert.equal(bootProfile('overwhelmed', 'reader').app, 'reader');
});

test('appearance changes are returned as session overrides', () => {
  assert.deepEqual(bootProfile('overwhelmed', 'write'), {
    mood: 'overwhelmed', app: 'write', appearance: { quiet: true, dnd: true },
  });
  assert.deepEqual(bootProfile('tired', 'study').appearance, { largeText: true, reducedMotion: true, brightness: 88 });
});

test('Everyday and Gentle open their home layouts while skipping resumes the saved app', () => {
  assert.deepEqual(bootProfile('steady', 'write'), { mood: 'steady', app: null, appearance: {} });
  assert.equal(bootProfile('tired', 'write').app, null);
  assert.deepEqual(bootProfile('', 'write'), { mood: '', app: 'write', appearance: {} });
  assert.deepEqual(bootProfile('', 'camera'), { mood: '', app: 'camera', appearance: {} });
  assert.deepEqual(bootProfile('unknown', 'unknown'), { mood: '', app: null, appearance: {} });
});
