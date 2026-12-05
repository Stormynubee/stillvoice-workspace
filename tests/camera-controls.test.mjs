import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createDwellController,
  createMotionArming,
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

test('tracking loss cancels an incomplete selection', () => {
  const dwell = createDwellController()
  const target = {}
  dwell.update(target, 20, 700)
  dwell.update(target, 680, 700)
  dwell.reset()
  assert.deepEqual(dwell.update(target, 800, 700), { progress: 0, activate: false })
  assert.equal(dwell.update(target, 1500, 700).activate, true)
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
