import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptBlinkCalibration, createBlinkController, eyesOpen, fitBlinkCalibration, fitOpenBaseline, noteOpenSample,
} from '../src/camera/blink-gesture.mjs';

const opened = { left: .11, right: .18 };
const shut = { left: .91, right: .83 };
const profile = { open: { left: .32, right: .35 }, closed: { left: .65, right: .64 }, minHold: 240, maxHold: 850 };
const one = {}, two = {};

function frames(pattern) {
  return pattern.flatMap(([eye, count]) => Array(count).fill(eye))
    .map((eye, index) => ({ ...eye, time: index * 70 }));
}

function exercise(pattern, configured = profile) {
  const controller = createBlinkController(configured);
  return pattern.map(([time, eyes, target = one]) => ({ time, ...controller.update(eyes, target, time) }));
}

test('calibration separates natural blinks from two deliberately held closures', () => {
  const natural = frames([[opened, 11], [shut, 1], [opened, 10], [shut, 2], [opened, 9]]);
  const intentional = frames([[opened, 5], [shut, 6], [opened, 5], [shut, 5], [opened, 6]]);
  const result = fitBlinkCalibration(natural, intentional);
  assert.ok(result && result.minHold >= 220 && result.minHold < 350);
  assert.ok(result.closed.left > result.open.left);
  assert.equal(fitBlinkCalibration(natural, natural), null);
  assert.equal(fitBlinkCalibration(natural, frames([[opened, 12], [shut, 6], [opened, 10]])), null);
});

const begin = [[0, opened], [70, opened], [140, opened], [210, opened]];
const hold = [[280, shut], [350, shut], [420, shut], [490, shut], [560, shut]];

test('one deliberate blink confirms the preceding live target after reopening', () => {
  const got = exercise([...begin, ...hold, [630, opened], [700, opened], [770, opened]]);
  assert.ok(got.find(item => item.time === 490).holding);
  assert.deepEqual(got.filter(item => item.activate).map(item => item.time), [700]);
});

test('high and asymmetric resting scores calibrate only after two separated holds and a fitted reopen', () => {
  const resting = { left: .50, right: .53 };
  const uneven = { left: .47, right: .62 };
  const shut = { left: .94, right: .96 };
  const natural = frames([[resting, 18], [shut, 1], [resting, 16]]);
  const twoHolds = frames([[resting, 5], [shut, 6], [resting, 5], [shut, 6], [resting, 5]]);
  const profile = acceptBlinkCalibration(natural, twoHolds);
  assert.equal(eyesOpen(resting), false);
  assert.equal(eyesOpen(resting, profile), true);
  assert.equal(eyesOpen(shut, profile), false);
  assert.equal(acceptBlinkCalibration(frames([[uneven, 24]]), frames([[uneven, 5], [shut, 6], [uneven, 5], [shut, 6], [uneven, 4]])).open.right > uneven.right, true);
  assert.equal(acceptBlinkCalibration(natural, frames([[resting, 8], [shut, 6], [resting, 8]])), null);
  assert.equal(acceptBlinkCalibration(natural, frames([[resting, 4], [{ left: .94, right: .53 }, 8], [resting, 4], [{ left: .94, right: .53 }, 8], [resting, 4]])), null);
  const gapped = twoHolds.map(frame => ({ ...frame }));
  gapped[gapped.length - 1] = { ...resting, time: gapped.at(-2).time + 400 };
  assert.equal(acceptBlinkCalibration(natural, gapped), null);
  const stillClosed = twoHolds.slice(0, -5);
  assert.equal(eyesOpen(stillClosed.at(-1), profile), false);
  assert.equal(acceptBlinkCalibration(natural, stillClosed), null);
});

test('an open-eye baseline is learned from stable samples and rejects blinks and gaps', () => {
  const resting = { left: .50, right: .53 };
  const stable = frames([[resting, 12]]);
  const baseline = fitOpenBaseline(stable);
  assert.equal(eyesOpen(resting, baseline), true);
  assert.equal(eyesOpen({ left: .90, right: .88 }, baseline), false);
  assert.equal(fitOpenBaseline(frames([[resting, 4], [{ left: .92, right: .90 }, 2], [resting, 8]])), null);
  assert.equal(fitOpenBaseline(stable.map((frame, index) => index === 6 ? { ...frame, time: frame.time + 300 } : frame)), null);
  assert.equal(fitOpenBaseline(frames([[resting, 8]]).map((frame, index) => ({ ...frame, time: index * 20 }))), null);
  assert.deepEqual(noteOpenSample(stable, null, stable.at(-1).time + 70), []);
});

test('ordinary blinks, winks, tracking gaps, and changing targets discard confirmation', () => {
  for (const pattern of [
    [...begin, [280, shut], [350, opened], [420, opened], [490, opened]],
    [...begin, ...hold.map(([time]) => [time, { left: .93, right: .25 }]), [630, opened], [700, opened]],
    [...begin, ...hold, [840, shut], [910, opened], [980, opened]],
    [...begin, ...hold.slice(0, 3), [490, null], [560, shut], [630, opened], [700, opened]],
    [...begin, ...hold, [630, opened, two], [700, opened, two]],
    [...begin, ...hold, ...[630, 700, 770, 840, 910, 980, 1050, 1120, 1190].map(time => [time, shut]), [1260, opened], [1330, opened]],
  ]) assert.equal(exercise(pattern).some(item => item.activate), false);
});
