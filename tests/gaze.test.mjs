import assert from 'node:assert/strict';
import test from 'node:test';
import { fitGaze, keepGazeProfile, projectGaze, gazeCalibrationKey, GAZE_CHECKS, GAZE_TARGETS } from '../src/camera/gaze-calibration.mjs';
import { readFaceInput } from '../src/camera/face-input.mjs';

function samples(point, index) {
  return Array.from({ length: 8 }, (_, frame) => [
    (point.x - .5) * .45 + Math.sin(frame) * .001,
    (point.y - .5) * .32 + Math.cos(frame) * .001,
    Math.sin(index) * .023,
    Math.cos(index * 2) * .021,
  ]);
}

const fitTargets = GAZE_TARGETS.map((point, i) => ({ point, frames: samples(point, i) }));
const checkTargets = GAZE_CHECKS.map((point, i) => ({ point, frames: samples(point, i + 21) }));

test('gaze maps independent eye and head measurements and passes withheld targets', () => {
  const fit = fitGaze(fitTargets, checkTargets);
  assert.ok(fit && fit.maxError < .05);
  const target = { x: .61, y: .72 };
  const estimate = projectGaze(fit, samples(target, 36)[4]);
  assert.ok(Math.hypot(target.x - estimate.x, target.y - estimate.y) < .04);
});

test('a rejected replacement keeps the last gaze profile that passed', () => {
  const fit = fitGaze(fitTargets, checkTargets);
  assert.equal(keepGazeProfile(fit, null), fit);
  assert.equal(keepGazeProfile(fit, { maxError: 4 }), fit);
  assert.equal(keepGazeProfile(null, null), null);
  assert.equal(keepGazeProfile(null, fit), fit);
});

test('a fit rejects missing eyes and errors on independent targets', () => {
  assert.equal(fitGaze(fitTargets, []), null);
  const mismatched = checkTargets.map(entry => ({ ...entry, frames: samples({ x: .99, y: .01 }, 0) }));
  assert.equal(fitGaze(fitTargets, mismatched), null);
  const incomplete = fitTargets.map(entry => ({ ...entry, frames: [[NaN, 0, 0, 0]] }));
  assert.equal(fitGaze(incomplete, checkTargets), null);
});

test('camera, display scale, and viewport position are part of the calibration identity', () => {
  const context = { deviceId: 'camera-a', videoWidth: 640, videoHeight: 480, width: 1200, height: 750,
    screenX: 12, screenY: 20, screenWidth: 1536, screenHeight: 864, scale: 1.25, mirror: true };
  const key = gazeCalibrationKey(context);
  assert.equal(gazeCalibrationKey({ ...context }), key);
  for (const changed of [{ deviceId: 'camera-b' }, { scale: 1.5 }, { screenX: -900 }, { width: 1000 }, { mirror: false }]) {
    assert.notEqual(gazeCalibrationKey({ ...context, ...changed }), key);
  }
});

test('iris landmarks and closure scores are separate measurements', () => {
  const points = [];
  for (const [id, x, y] of [[33,.31,.42],[133,.43,.42],[362,.57,.42],[263,.69,.42],
    [468,.38,.422],[473,.64,.422],[234,.22,.48],[454,.78,.48],[10,.5,.25],[152,.5,.75],[1,.5,.5]]) {
    points[id] = { x, y };
  }
  const categories = [{ categoryName: 'eyeBlinkLeft', score: .21 }, { categoryName: 'eyeBlinkRight', score: .32 }];
  const result = readFaceInput(points, categories, 4 / 3);
  assert.deepEqual(result.eyes, { left: .21, right: .32 });
  assert.ok(result.features.every(Number.isFinite));
  delete points[468];
  assert.deepEqual(readFaceInput(points, categories, 4 / 3), { eyes: result.eyes, features: null });
});
