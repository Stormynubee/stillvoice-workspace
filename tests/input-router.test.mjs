import assert from 'node:assert/strict';
import test from 'node:test';
import { createInputRouter } from '../src/core/input-router.mjs';

test('an input session dispatches one final action to its captured context', () => {
  const commits = [];
  const target = { viewId: 'study', viewVersion: 1 };
  const router = createInputRouter({ getTarget: () => target, dispatch: action => commits.push(action) });
  const sessionId = router.begin('voice');
  const intent = { sessionId, source: 'voice', sequence: 1, kind: 'open-app', appId: 'write' };
  assert.equal(router.commit({ ...intent, final: false }).ok, false);
  assert.equal(router.commit({ ...intent, source: 'camera', final: true }).ok, false);
  assert.equal(router.commit({ ...intent, final: true }).ok, true);
  assert.equal(router.commit({ ...intent, final: true }).ok, false);
  assert.deepEqual(commits, [{ ...intent, final: true, target }]);
});

test('navigation, superseding input, timeout, and cancel reject late results', () => {
  let target = { viewId: 'write', viewVersion: 1 };
  let time = 0;
  const router = createInputRouter({
    getTarget: () => target, now: () => time, maxAgeMs: 100,
    dispatch: () => assert.fail('stale action dispatched'),
  });
  const commit = sessionId => router.commit({ sessionId, source: 'voice', sequence: 1, final: true, kind: 'open-app', appId: 'study' });
  const oldView = router.begin('voice');
  target = { viewId: 'write', viewVersion: 2 };
  assert.equal(commit(oldView).ok, false);
  const superseded = router.begin('voice');
  const expired = router.begin('voice');
  assert.equal(commit(superseded).ok, false);
  time = 101;
  assert.equal(commit(expired).ok, false);
  const cancelled = router.begin('voice');
  router.cancel(cancelled);
  assert.equal(commit(cancelled).ok, false);
});
