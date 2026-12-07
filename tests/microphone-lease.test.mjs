import assert from 'node:assert/strict';
import test from 'node:test';
import { createMicrophoneLease } from '../src/voice/microphone-lease.mjs';

test('microphone ownership is exclusive across pending requests and stale releases', () => {
  const lease = createMicrophoneLease();
  const releaseDictation = lease.acquire('dictation');
  assert.equal(typeof releaseDictation, 'function');
  assert.equal(lease.isBusy(), true);
  assert.equal(lease.isOwnedBy('dictation'), true);
  assert.equal(lease.currentOwner(), 'dictation');
  assert.equal(lease.acquire(), null);
  releaseDictation();
  assert.equal(lease.isBusy(), false);
  assert.equal(lease.currentOwner(), null);
  const releaseRecorder = lease.acquire();
  assert.equal(typeof releaseRecorder, 'function');
  releaseDictation();
  assert.equal(lease.acquire(), null);
  releaseRecorder();
  assert.equal(typeof lease.acquire(), 'function');
});
