import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizedAudioLevel } from '../src/affect/audio-level.mjs'

test('normalized microphone level responds to amplitude without retaining audio', () => {
  assert.equal(normalizedAudioLevel(new Float32Array()), 0)
  assert.equal(normalizedAudioLevel(new Float32Array([0, 0, 0])), 0)
  assert.ok(Math.abs(normalizedAudioLevel(new Float32Array([0.1, 0.1, 0.1, 0.1])) - 0.8) < 1e-6)
  assert.equal(normalizedAudioLevel(new Float32Array([1, -1])), 1)
  assert.equal(normalizedAudioLevel([Number.NaN, Number.NaN]), 0)
})
