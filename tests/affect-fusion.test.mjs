import assert from 'node:assert/strict'
import test from 'node:test'
import { createFusionEngine } from '../src/affect/fusion-engine.mjs'

function sample(now, extra = {}) {
  return {
    now,
    z: { rmssd: -2, hr: 1.8, au4: 1.8, valence: -1.2, ...extra.z },
    personal: { rmssd: true, hr: true, au4: true, valence: true, ...extra.personal },
    channels: {
      rppg: { sqi: 0.9, hr: 110, rmssd: 18, hrvReady: true, ...extra.rppg },
      face: { sqi: 0.9, au4: 0.7, valence: -0.6, arousal: 0.8, asymmetry: 0.05, ...extra.face },
      voice: extra.voice === undefined ? null : extra.voice,
      hci: extra.hci === undefined ? null : extra.hci,
    },
  }
}

test('fusion abstains on weak signals and weights supported channels', () => {
  const quiet = createFusionEngine()
  const weak = quiet.update({ now: 0, z: {}, personal: {}, channels: { rppg: { sqi: 0.2, reason: 'Hold still.' } } })
  assert.equal(weak.status, 'insufficient_signal')
  assert.equal(weak.stress, null)
  assert.match(weak.reason, /still/i)

  const engine = createFusionEngine()
  const first = engine.update(sample(0))
  assert.equal(first.status, 'ok')
  assert.ok(first.stress > 55, 'stress ' + first.stress)
  assert.equal(first.label, 'Elevated load')
  assert.ok(first.valence < 0)
  assert.deepEqual(first.active, ['pulse', 'face'])
  const second = engine.update(sample(1000, { z: { rmssd: 0, hr: 0, au4: 0, valence: 0 }, face: { valence: 0.1, arousal: 0.2, au4: 0.1 } }))
  assert.ok(second.stress < first.stress)

  const partial = createFusionEngine()
  const typingOnly = partial.update({
    now: 0,
    z: { typingErr: 2.2 },
    personal: { typingErr: true },
    channels: { hci: { sqi: 0.8, typingErr: 0.4 }, face: null, rppg: null, voice: null },
  })
  assert.equal(typingOnly.status, 'ok')
  assert.deepEqual(typingOnly.active, ['typing'])
  assert.equal(typingOnly.valence, null)
  assert.equal(typingOnly.arousal, null)

  const plugged = createFusionEngine()
  plugged.registerSensorAdapter(() => ({ id: 'wearable', sqi: 0.9, stress: 0.95 }))
  const withWearable = plugged.update(sample(0))
  assert.ok(withWearable.active.includes('wearable'))
})

test('each metric requires evidence and forgets its previous estimate when that evidence disappears', () => {
  const engine = createFusionEngine()
  const face = (value) => ({ sqi: 0.9, valence: value })
  const active = { rppg: { sqi: 0.9 }, voice: { sqi: 0.8, arousal: 0.5, valence: -0.5, event: 'cry' } }
  const before = engine.update({ channels: { ...active, face: face(-0.9) } })
  assert.equal(before.valence, -0.9)
  assert.equal(before.stress, null)
  assert.deepEqual(before.active, ['face', 'voice'])
  const gap = engine.update({ channels: active })
  assert.equal(gap.status, 'ok', 'arousal-only evidence is usable')
  assert.equal(gap.valence, null)
  assert.equal(gap.arousal, 0.5)
  assert.equal(gap.stress, null, 'an unscored voice event cannot affect load')
  assert.deepEqual(gap.active, ['voice'], 'pulse with no contributing data is not active')
  assert.equal(engine.update({ channels: { face: face(0.9) } }).valence, 0.9)
  const pulse = { channels: { rppg: { sqi: 0.9 } }, z: { hr: 3 } }
  assert.equal(engine.update({ ...pulse, now: 0 }).label, 'Elevated load')
  assert.equal(engine.update({ ...pulse, now: 20_000 }).label, 'Elevated load')
  assert.equal(engine.update(pulse).valence, null)
})

test('an hour of fusion stays inside a laptop budget', () => {
  const engine = createFusionEngine()
  const before = process.memoryUsage().heapUsed
  const started = performance.now()
  let last
  for (let index = 0; index < 3600; index += 1) last = engine.update(sample(index * 1000))
  const elapsed = performance.now() - started
  const heap = process.memoryUsage().heapUsed - before
  assert.ok(elapsed < 1500, 'elapsed ' + elapsed)
  assert.ok(heap < 40 * 1024 * 1024, 'heap ' + heap)
  assert.equal(last.status, 'ok')
})
