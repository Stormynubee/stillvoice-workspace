import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyTracking,
  createDwellController,
  createMotionArming,
  dwellProfile,
  dwellTime,
  keyboardAction,
  mapMotionPoint,
  previewRect,
} from '../src/camera/controls.mjs'

test('one completed dwell activates a button until the pointer leaves and returns', () => {
  const dwell = createDwellController()
  const target = {}
  assert.deepEqual(dwell.update(target, 100, 700), { progress: 0, activate: false })
  assert.deepEqual(dwell.update(target, 450, 700), { progress: 0.5, activate: false })
  assert.deepEqual(dwell.update(target, 800, 700), { progress: 1, activate: true })
  assert.deepEqual(dwell.update(target, 1600, 700), { progress: 1, activate: false })
  dwell.update(null, 1700, 700)
  assert.equal(dwell.update(target, 1900, 700).activate, false)
  assert.equal(dwell.update(target, 2600, 700).activate, true)
})

test('dwell timings inherit the workspace speed and validate saved choices', () => {
  const initial = dwellProfile()
  assert.deepEqual(initial, { workspace: 700, typing: null, editing: 1000 })
  const saved = dwellProfile({ workspace: 500, typing: 400, editing: 1800 })
  assert.equal(dwellTime(saved, 'typing'), 400)
  assert.equal(dwellTime(saved, 'editing'), 1800)
  assert.equal(dwellTime(saved, 'not-a-target-type'), 500)
  const invalid = dwellProfile({ workspace: '500', typing: -300, editing: Infinity })
  assert.deepEqual(invalid, initial)
  assert.equal(dwellTime(dwellProfile({ workspace: 1400 }), 'typing'), 1400)
})

test('a shortened dwell cannot complete an old hold or repeat a completed hold', () => {
  const dwell = createDwellController()
  const target = {}
  dwell.update(target, 100, 1000)
  dwell.update(target, 650, 1000)
  assert.deepEqual(dwell.update(target, 660, 400), { progress: 0, activate: false })
  assert.equal(dwell.update(target, 1060, 400).activate, true)
  assert.deepEqual(dwell.update(target, 1100, 500), { progress: 1, activate: false })
  assert.equal(dwell.update(target, 1700, 500).activate, false)
})

test('tracking loss cancels an incomplete selection', () => {
  const dwell = createDwellController()
  const target = {}
  dwell.update(target, 20, 700)
  dwell.update(target, 680, 700)
  dwell.reset()
  assert.deepEqual(dwell.update(target, 800, 700), { progress: 0, activate: false })
  assert.equal(dwell.update(target, 1500, 700).activate, true)
})

test('a brief closure pauses dwell progress and does not repeat a completed selection', () => {
  const dwell = createDwellController()
  const target = {}
  const other = {}
  dwell.update(target, 0, 700)
  dwell.update(target, 600, 700)
  const paused = dwell.update(target, 650, 700, { paused: true })
  const stillPaused = dwell.update(target, 900, 700, { paused: true })
  assert.equal(paused.activate, false)
  assert.equal(stillPaused.activate, false)
  assert.equal(stillPaused.progress, paused.progress)
  const resumed = dwell.update(target, 960, 700)
  assert.equal(resumed.activate, false)
  assert.ok(Math.abs(resumed.progress - (650 / 700)) < .001)
  assert.equal(dwell.update(target, 1010, 700).activate, true)
  assert.equal(dwell.update(target, 1080, 700, { paused: true }).activate, false)
  assert.equal(dwell.update(target, 1300, 700).activate, false)
  dwell.update(other, 1400, 700)
  dwell.update(other, 1460, 700, { paused: true })
  assert.equal(dwell.update(target, 1520, 700, { paused: true }).progress, 0)
  assert.equal(dwell.update(other, 1580, 700).progress, 0)
  const gapped = createDwellController(250)
  gapped.update(target, 0, 700)
  gapped.update(target, 70, 700, { paused: true })
  assert.equal(gapped.update(target, 400, 700, { paused: true }).progress, 0)
})

test('slow detection is separate from a missing face or missing eye landmarks', () => {
  assert.deepEqual(classifyTracking({
    latencyMs: 40, detectorMs: 30, hasPoint: true, hasEyes: true, hasFeatures: true, requiresEyes: true, requiresFeatures: true,
  }), { status: 'active', signal: 'ready', preview: true, select: true })
  assert.equal(classifyTracking({
    latencyMs: 40, detectorMs: 30, hasPoint: true, hasEyes: false, hasFeatures: true, requiresEyes: false, requiresFeatures: false,
  }).select, true)
  assert.deepEqual(classifyTracking({
    latencyMs: 320, detectorMs: 300, hasPoint: true, hasEyes: true, hasFeatures: true, requiresEyes: true, requiresFeatures: true,
  }), { status: 'slow', signal: 'slow', preview: true, select: false })
  assert.equal(classifyTracking({
    latencyMs: 40, detectorMs: 20, hasPoint: false, hasEyes: false, hasFeatures: false, requiresEyes: true, requiresFeatures: true,
  }).status, 'seeking')
  assert.equal(classifyTracking({
    latencyMs: 40, detectorMs: 20, hasPoint: true, hasEyes: false, hasFeatures: true, requiresEyes: true, requiresFeatures: true,
  }).signal, 'eyes')
  assert.equal(classifyTracking({
    latencyMs: 40, detectorMs: 20, hasPoint: true, hasEyes: true, hasFeatures: false, requiresEyes: true, requiresFeatures: true,
  }).signal, 'iris')
  assert.equal(classifyTracking({
    latencyMs: 40, detectorMs: 20, hasPoint: true, hasEyes: false, hasFeatures: false, requiresEyes: false, requiresFeatures: false,
  }).select, true)
})

test('results separated by a stalled worker cannot complete a dwell', () => {
  const dwell = createDwellController(250)
  const target = {}
  dwell.update(target, 100, 700)
  assert.deepEqual(dwell.update(target, 850, 700), { progress: 0, activate: false })
})

test('tracking arms only after intentional movement and disarms on loss', () => {
  const motion = createMotionArming()
  assert.equal(motion.update({ x: 0.5, y: 0.5 }), false)
  assert.equal(motion.update({ x: 0.51, y: 0.49 }), false)
  assert.equal(motion.update({ x: 0.55, y: 0.5 }), true)
  assert.equal(motion.update({ x: 0.5, y: 0.5 }), true)
  motion.reset()
  assert.equal(motion.update({ x: 0.2, y: 0.2 }), false)
})

test('preview bounds follow the same centered contain sizing as the video', () => {
  assert.deepEqual(previewRect(960, 540, 640, 480), {
    x: 120, y: 0, width: 720, height: 540,
  })
  assert.deepEqual(previewRect(500, 500, 1920, 1080), {
    x: 0, y: 109.375, width: 500, height: 281.25,
  })
  assert.equal(previewRect(500, 500, 0, 0), null)
})

test('motion calibration centers the current point and honors mirroring once', () => {
  const center = { x: 0.55, y: 0.35 }
  assert.deepEqual(mapMotionPoint(center, center, 'hand', true), { x: 0.5, y: 0.5 })
  const next = { x: 0.75, y: 0.35 }
  assert.ok(mapMotionPoint(next, center, 'hand', false).x > 0.5)
  assert.ok(mapMotionPoint(next, center, 'hand', true).x < 0.5)
  assert.deepEqual(mapMotionPoint({ x: -1, y: 3 }, center, 'face', false), { x: 0, y: 1 })
})

test('keyboard action output has a stable shell contract', () => {
  assert.deepEqual(keyboardAction('a', false), { type: 'insert', text: 'a' })
  assert.deepEqual(keyboardAction('a', true), { type: 'insert', text: 'A' })
  assert.deepEqual(keyboardAction('7', true), { type: 'insert', text: '7' })
  assert.deepEqual(keyboardAction('space', false), { type: 'space' })
  assert.deepEqual(keyboardAction('backspace', false), { type: 'backspace' })
  assert.deepEqual(keyboardAction('undo', false), { type: 'undo' })
})
