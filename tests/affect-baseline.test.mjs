import assert from 'node:assert/strict'
import test from 'node:test'
import { circadianBucket, createBaseline, resolveZ } from '../src/affect/baseline-engine.mjs'

test('baselines stay in their time of day and ignore tense samples', () => {
  const baseline = createBaseline()
  const morning = new Date('2026-07-15T09:00:00')
  const evening = new Date('2026-07-15T20:00:00')
  assert.equal(circadianBucket(morning), 'morning')
  assert.equal(circadianBucket(evening), 'evening')
  for (let index = 0; index < 8; index += 1) {
    assert.equal(baseline.observe({ bucket: 'morning', feature: 'hr', value: 70, neutral: true }), true)
    baseline.observe({ bucket: 'evening', feature: 'hr', value: 62, neutral: true })
  }
  for (let index = 0; index < 5; index += 1) {
    assert.equal(baseline.observe({ bucket: 'morning', feature: 'hr', value: 140, neutral: false }), false)
  }
  assert.ok(Math.abs(baseline.toJSON().buckets.morning.hr.mean - 70) < 0.01)
  assert.equal(baseline.z('evening', 'hr', 62), 0)
  const high = baseline.z('morning', 'hr', 140)
  assert.ok(high > 3)
  assert.equal(baseline.z('morning', 'hr', 1000), 4)
  assert.equal(resolveZ(createBaseline(), 'morning', 'hr', 74).personal, false)
  const personal = resolveZ(baseline, 'morning', 'hr', 70)
  assert.equal(personal.personal, true)
  assert.ok(Math.abs(personal.z) < 0.2)
})

test('typing baselines do not cross tasks', () => {
  const baseline = createBaseline()
  for (let index = 0; index < 8; index += 1) {
    baseline.observe({ bucket: 'afternoon', feature: 'typingErr', value: 0.04, neutral: true, task: 'write' })
  }
  assert.equal(baseline.z('afternoon', 'typingErr', 0.04, 'terminal'), null)
  assert.ok(Math.abs(baseline.z('afternoon', 'typingErr', 0.04, 'write')) < 0.2)
  const restored = createBaseline(baseline.toJSON())
  assert.equal(restored.z('afternoon', 'typingErr', 0.2, 'write') > 1, true)
})

test('baseline features do not reuse incompatible observations', () => {
  const stat = { mean: 0.7, m2: 1, count: 10 }
  const baseline = createBaseline({ buckets: { morning: {
    valence: stat, arousal: stat, vocalArousal: stat, 'vocalArousal:v2': stat, vocalJitter: stat, 'write:typingErr': stat,
  } } })
  for (const [feature, version] of [['valence', 2], ['arousal', 2], ['vocalArousal', 3], ['vocalJitter', 2]]) {
    assert.equal(baseline.z('morning', feature, 0.7), null)
    baseline.observe({ bucket: 'morning', feature, value: 0.3, neutral: true })
    assert.equal(baseline.toJSON().buckets.morning[`${feature}:v${version}`].count, 1)
  }
  assert.deepEqual(baseline.toJSON().buckets.morning['vocalArousal:v2'], stat)
  assert.equal(baseline.z('morning', 'typingErr', 0.7, 'write'), 0)
})
