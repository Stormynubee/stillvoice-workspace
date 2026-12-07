import assert from 'node:assert/strict';
import test from 'node:test';
import { calibrateVocalGesture, createVocalGesture, describeVocalFrame } from '../src/voice/vocal-gestures.mjs';

const tone = { rms: 0.065, pitch: 172 };
const silence = { rms: 0.002, pitch: null };
const speech = { rms: 0.06, pitch: null };

function play(detector, sequence) {
  const events = [];
  let time = 0;
  for (const [frame, count] of sequence) {
    for (let i = 0; i < count; i++) {
      const event = detector.push(frame, time);
      if (event) events.push({ ...event, time });
      time += 32;
    }
  }
  return events;
}

test('a pair of short hums triggers once and only after a quiet release', () => {
  const schedule = [[silence, 6], [tone, 7], [silence, 5], [tone, 7], [silence, 20]];
  const events = play(createVocalGesture(), schedule);
  assert.equal(events.length, 1);
  assert.equal(events[0].pitch, 172);
  assert.ok(events[0].time >= (6 + 7 + 5 + 7) * 32 + 128);
});

test('a long hum, speech, pitch change, and missing frames cancel the pattern', () => {
  const arm = [[silence, 6], [tone, 7], [silence, 5]];
  assert.deepEqual(play(createVocalGesture(), [[silence, 8], [tone, 40], [silence, 20]]), []);
  assert.deepEqual(play(createVocalGesture(), [...arm, [speech, 4], [tone, 7], [silence, 12]]), []);
  assert.deepEqual(play(createVocalGesture(), [...arm, [{ ...tone, pitch: 100 }, 7], [silence, 12]]), []);
  const detector = createVocalGesture();
  play(detector, arm);
  assert.equal(detector.push(tone, 4000), null);
  assert.equal(detector.push(silence, 4200), null);
});

test('calibration preserves only noise threshold and measured pitch', () => {
  assert.deepEqual(calibrateVocalGesture([0.002, 0.001, 0.003], tone), { floor: 0.018, pitch: 172 });
  assert.equal(calibrateVocalGesture([0.045, 0.037, 0.054], tone), null);
});

test('16 kHz frame analysis finds a low steady tone and rejects silence and impulses', () => {
  const samples = Float32Array.from({ length: 512 }, (_, i) => 0.12 * Math.sin(2 * Math.PI * 176 * i / 16000));
  const hum = describeVocalFrame(samples);
  assert.ok(Math.abs(hum.pitch - 176) < 12);
  assert.ok(hum.rms > 0.07 && hum.rms < 0.1);
  assert.equal(describeVocalFrame(new Float32Array(512)).pitch, null);
  const pop = new Float32Array(512);
  pop[50] = 0.9;
  assert.equal(describeVocalFrame(pop).pitch, null);
});

test('a hum can begin or end in the middle of a PCM frame', () => {
  const pcm = new Float32Array(16000 * 3);
  for (const start of [1.55, 2.03]) {
    for (let i = 0; i < 3680; i++) pcm[Math.round(start * 16000) + i] = 0.15 * Math.sin(2 * Math.PI * 176 * i / 16000);
  }
  const detector = createVocalGesture();
  const events = [];
  for (let i = 0; i + 512 <= pcm.length; i += 512) {
    const event = detector.push(describeVocalFrame(pcm.subarray(i, i + 512)), i / 16);
    if (event) events.push(event);
  }
  assert.equal(events.length, 1);
  assert.ok(Math.abs(events[0].pitch - 176) < 12);
});
