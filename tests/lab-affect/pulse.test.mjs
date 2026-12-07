import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimatePulse } from './pulse.mjs'

function random(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function series(seconds, rate, paint) {
  const count = Math.round(seconds * rate) + 1
  const samples = []
  for (let index = 0; index < count; index += 1) {
    const t = index * 1000 / rate
    samples.push({ t, ...paint(t / 1000, index) })
  }
  return samples
}

function pulseTone(bpm, extra = () => 0) {
  return series(30, 30, seconds => {
    const wave = Math.sin(2 * Math.PI * (bpm / 60) * seconds) + extra(seconds)
    return { r: 90 + 0.4 * wave, g: 110 + 1.2 * wave, b: 80 + 0.2 * wave }
  })
}

test('a clean synthetic pulse reports its rate', () => {
  for (const bpm of [72, 90]) {
    const result = estimatePulse(pulseTone(bpm))
    assert.equal(result.kind, 'pulse')
    assert.ok(Math.abs(result.bpm - bpm) <= 2, `${bpm} bpm was read as ${result.bpm}`)
    assert.deepEqual(Object.keys(result).sort(), ['bpm', 'kind'])
  }
})

test('constant light, clipping, and a shared brightness jump abstain', () => {
  const steady = series(30, 30, () => ({ r: 100, g: 120, b: 90 }))
  assert.deepEqual(estimatePulse(steady), { kind: 'insufficient_signal', reason: 'degenerate_window' })

  const clipped = pulseTone(72)
  clipped[400].g = 255
  assert.deepEqual(estimatePulse(clipped), { kind: 'insufficient_signal', reason: 'clipped' })

  const jump = series(30, 30, seconds => {
    const gain = seconds < 15 ? 1 : 1.7
    return { r: 90 * gain, g: 110 * gain, b: 80 * gain }
  })
  assert.equal(estimatePulse(jump).kind, 'insufficient_signal')
  assert.equal(Object.hasOwn(estimatePulse(jump), 'bpm'), false)
})

test('noise and two competing rhythms abstain', () => {
  const noise = series(30, 30, (_, index) => {
    const value = random(index + 11)
    return { r: 90 + value() * 3, g: 110 + value() * 3, b: 80 + value() * 3 }
  })
  assert.equal(estimatePulse(noise).kind, 'insufficient_signal')

  const competing = series(30, 30, seconds => {
    const wave = Math.sin(2 * Math.PI * 1.2 * seconds) + Math.sin(2 * Math.PI * 2 * seconds)
    return { r: 90 + 0.5 * wave, g: 110 + 1.4 * wave, b: 80 + 0.25 * wave }
  })
  assert.deepEqual(estimatePulse(competing), { kind: 'insufficient_signal', reason: 'no_peak' })
})

test('gaps, reordered frames, and a short window abstain', () => {
  const missing = pulseTone(72)
  missing.splice(200, 4)
  assert.equal(estimatePulse(missing).reason, 'gap')

  const reordered = pulseTone(90)
  const swapped = reordered[20]
  reordered[20] = reordered[21]
  reordered[21] = swapped
  assert.equal(estimatePulse(reordered).reason, 'reordered')

  const duplicate = pulseTone(72)
  duplicate.splice(30, 0, { ...duplicate[30] })
  assert.equal(estimatePulse(duplicate).reason, 'duplicate')

  assert.equal(estimatePulse(series(8, 30, () => ({ r: 90, g: 110, b: 80 }))).reason, 'too_short')
  assert.equal(estimatePulse([{ t: 0, r: Number.NaN, g: 1, b: 1 }, { t: 40, r: 1, g: 1, b: 1 }, { t: 80, r: 1, g: 1, b: 1 }]).reason, 'nonfinite')
})
