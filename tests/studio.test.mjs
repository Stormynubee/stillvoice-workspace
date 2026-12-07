import assert from 'node:assert/strict';
import test from 'node:test';
import { commandKey, webDestination, sessionModes } from '../src/core/studio.mjs';
import { createDirectionalGesture } from '../src/camera/directions.mjs';

test('workspace shortcuts are deliberate and repeat-safe', () => {
  assert.equal(commandKey({ code: 'Backslash', ctrlKey: true }), 'lock');
  assert.equal(commandKey({ code: 'Space', ctrlKey: true, shiftKey: true }), 'start');
  assert.equal(commandKey({ code: 'MetaLeft' }), 'meta');
  assert.equal(commandKey({ code: 'Backslash', ctrlKey: true, repeat: true }), null);
});
test('web search uses HTTPS and blocks local, credentialed and unsafe URLs', () => {
  assert.match(webDestination('study tools'), /^https:\/\/duckduckgo\.com\/\?q=study\+tools$/);
  assert.equal(webDestination('file:///etc/passwd'), null);
  assert.equal(webDestination('http://127.0.0.1:3000'), null);
  assert.equal(webDestination('https://127.1'), null);
  assert.equal(webDestination('https://user@example.com'), null);
  assert.equal(webDestination('example.com'), 'https://example.com/');
});
test('Focus and Reset open their tools while Gentle and Everyday open their home layouts', () => {
  assert.deepEqual(sessionModes.map(mode => mode.app), ['focus', 'reset', null, null]);
});
test('direction cues require a centered pause, a clear hold and a return', () => {
  const cue = createDirectionalGesture();
  assert.equal(cue.update({x:.8,y:.5}, 10), null);
  assert.equal(cue.update({x:.5,y:.5}, 100), null);
  assert.equal(cue.update({x:.5,y:.5}, 420), null);
  assert.equal(cue.update({x:.8,y:.5}, 480), null);
  assert.equal(cue.update({x:.8,y:.5}, 630), 'right');
  assert.equal(cue.update({x:.8,y:.5}, 780), null);
  cue.reset();
  assert.equal(cue.update({x:.5,y:.8}, 820), null);
});
