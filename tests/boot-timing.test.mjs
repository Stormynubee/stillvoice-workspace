import assert from 'node:assert/strict';
import test from 'node:test';
import { bootIntroDelay } from '../src/core/boot-timing.mjs';

test('the full boot splash holds for three seconds and the reduced-motion version is shorter', () => {
  assert.equal(bootIntroDelay(false), 3000);
  assert.equal(bootIntroDelay(true), 1000);
});
