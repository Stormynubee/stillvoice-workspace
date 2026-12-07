import assert from 'node:assert/strict'
import test from 'node:test'
import { combineAffectCues, expressionsDuringSpeech, pitchDelivery } from '../src/affect/combined-cue.mjs'
import { voiceMaxAge, voiceToneCandidate } from '../src/affect/voice-session.mjs'

test('one known tone and a contemporaneous stable expression can agree', () => {
  const voice = { hasSpeech: true, at: 4000, candidate: voiceToneCandidate({ hasSpeech: true, emotion: '<|HAPPY|>' }) }
  const inputs = { face: 'happiness', faceDuringSpeech: [{ expression: 'happiness' }], voice, now: 4100 }
  assert.deepEqual(combineAffectCues(inputs), { kind: 'agreement', label: 'happy' })
  assert.deepEqual(combineAffectCues({ ...inputs, faceDuringSpeech: [] }), { kind: 'face', label: 'happiness', speech: true })
  assert.deepEqual(combineAffectCues({ ...inputs, face: '' }), { kind: 'speech' })
  assert.deepEqual(combineAffectCues({ ...inputs, voice: { ...voice, hasSpeech: false } }), { kind: 'face', label: 'happiness', speech: false })
  assert.deepEqual(combineAffectCues({ ...inputs, now: voice.at + voiceMaxAge }), { kind: 'face', label: 'happiness', speech: false })
})

test('a confirmed conflicting tone is not averaged into a new label', () => {
  const inputs = { face: 'neutral', faceDuringSpeech: [{ expression: 'neutral' }], now: 5100,
    voice: { hasSpeech: true, at: 5000, candidate: 'sad', emotion: 'sad' } }
  assert.deepEqual(combineAffectCues(inputs), { kind: 'mixed', face: 'neutral', voice: 'sad' })
  assert.deepEqual(combineAffectCues({ ...inputs, faceDuringSpeech: [] }), { kind: 'separate', face: 'neutral', voice: 'sad' })
  assert.deepEqual(combineAffectCues({ ...inputs, face: '' }), { kind: 'voice', label: 'sad' })
  assert.equal(voiceToneCandidate({ hasSpeech: true, emotion: '<|EMO_UNKNOWN|>' }), '')
})

test('expression pairing uses the spoken interval and does not skip ambiguity', () => {
  const faces = [
    { at: 200, expression: 'disgust' },
    { at: 900, expression: 'happiness' },
    { at: 1400, expression: '' },
    { at: 1800, expression: 'neutral' },
  ]
  assert.deepEqual(expressionsDuringSpeech(faces, { start: 600, end: 1000 }), [faces[1]])
  assert.deepEqual(expressionsDuringSpeech(faces, { start: 600, end: 1500 }), faces.slice(1, 3))
  assert.deepEqual(expressionsDuringSpeech(faces, { start: 210, end: 600 }), [])
})

test('only a repeatable voice label can break a real two-frame facial tie', () => {
  const voice = { hasSpeech: true, at: 4000, candidate: 'neutral', emotion: 'neutral', pitchSpan: 7 }
  const close = { expression: '', scores: [{ label: 'happiness', score: 0.53 }, { label: 'neutral', score: 0.47 }] }
  const weak = { expression: '', scores: [{ label: 'happiness', score: 0.55 }, { label: 'neutral', score: 0.15 }] }
  const inputs = { face: '', faceAvailable: true, faceDuringSpeech: [close, close], voice, now: 4100 }
  assert.deepEqual(combineAffectCues(inputs), { kind: 'voice-assisted', label: 'neutral' })
  for (const patch of [
    { faceDuringSpeech: [close] },
    { faceDuringSpeech: [weak, close] },
    { faceAvailable: false },
    { voice: { ...voice, candidate: 'sad', emotion: 'sad' } },
  ]) assert.equal(combineAffectCues({ ...inputs, ...patch }).kind, 'voice')
  assert.deepEqual(combineAffectCues({ ...inputs, voice: { ...voice, emotion: '' } }), { kind: 'speech' })
  const clear = { expression: 'happiness' }
  assert.equal(combineAffectCues({ ...inputs, face: 'happiness', faceDuringSpeech: [close, clear] }).kind, 'mixed')
})

test('pitch variation can describe delivery but cannot supply an emotion', () => {
  const voice = { hasSpeech: true, at: 4000, pitchSpan: 6, f0: 174 }
  const inputs = { face: 'neutral', faceDuringSpeech: [{ expression: 'neutral' }], voice, now: 4100 }
  assert.deepEqual(combineAffectCues(inputs), { kind: 'face', label: 'neutral', speech: true, delivery: 'varied' })
  assert.deepEqual(combineAffectCues({ ...inputs, face: '' }), { kind: 'speech' })
  assert.equal(pitchDelivery(1), 'steady')
  assert.equal(pitchDelivery(null), '')
})
