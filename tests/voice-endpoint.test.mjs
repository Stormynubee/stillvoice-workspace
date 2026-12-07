import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandEndpoint } from '../src/voice/command-endpoint.mjs';

const frameMs = 32;
const quiet = new Float32Array(512);
const samples = (amplitude, offset = 0) => Float32Array.from(quiet, (_, index) =>
  offset + amplitude * Math.sin(index * 2 * Math.PI / 81));
const voice = samples(0.045);

function recording() {
  const endpoint = createCommandEndpoint();
  let time = 0;
  return (frames, frame) => Array.from({ length: frames }, () => {
    time += frameMs;
    return endpoint.push(frame, time);
  }).filter(Boolean).length;
}

test('finishes once after speech followed by a sustained pause', () => {
  const push = recording();
  assert.equal(push(36, quiet), 0);
  assert.equal(push(10, voice), 0);
  assert.equal(push(10, quiet), 0);
  assert.equal(push(7, voice), 0);
  assert.equal(push(14, quiet), 0);
  assert.equal(push(2, quiet), 1);
  assert.equal(push(25, quiet), 0);
});

test('silence, a click, DC offset and steady low background do not complete a command', () => {
  const push = recording();
  assert.equal(push(35, samples(0.004, 0.22)), 0);
  assert.equal(push(1, samples(0.52)), 0);
  assert.equal(push(35, samples(0.004, 0.22)), 0);
  assert.equal(push(35, samples(0, 0.3)), 0);
});

test('an audio gap discards the prior endpoint and later speech can still finish', () => {
  const endpoint = createCommandEndpoint();
  let time = 16;
  for (let index = 0; index < 10; index++, time += frameMs) assert.equal(endpoint.push(voice, time), false);
  time += 300;
  for (let index = 0; index < 20; index++, time += frameMs) assert.equal(endpoint.push(quiet, time), false);
  for (let index = 0; index < 8; index++, time += frameMs) assert.equal(endpoint.push(voice, time), false);
  const ready = Array.from({ length: 17 }, () => {
    time += frameMs;
    return endpoint.push(quiet, time);
  });
  assert.equal(ready.filter(Boolean).length, 1);
});
