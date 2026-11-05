import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceReminder, armReminder, checkInResult, focusBlockKey } from '../src/core/private-check-in.mjs'
import { localize } from '../src/core/shell.mjs'

const timer = { mode: 'pomodoro', phase: 'focus', status: 'running', started: 1000, deadline: 901000 }
const context = elapsed => ({ wallMs: 1000 + elapsed, monoMs: elapsed, allowed: true })

test('a private check-in accepts only the two self-report fields', () => {
  assert.equal(checkInResult({ stress: null, mood: null }), null)
  assert.equal(checkInResult({ stress: '90', mood: 'calm' }), null)
  assert.equal(checkInResult({ stress: 'low', mood: 'happy' }), null)
  assert.equal(checkInResult({ stress: 'low', mood: 'calm', note: 'kept' }), null)
  assert.equal(checkInResult(['low', 'calm']), null)
  assert.equal(checkInResult({ stress: 'low' }), null)
  assert.deepEqual(checkInResult({ stress: 'high', mood: 'focused' }, 'low'), {
    source: 'self_report', stress: 'high', mood: 'focused', comparison: 'higher',
  })
  assert.equal(checkInResult({ stress: 'low', mood: null }, 'high').comparison, 'lower')
  assert.equal(checkInResult({ stress: 'moderate', mood: 'okay' }, 'moderate').comparison, 'same')
  assert.equal(checkInResult({ stress: 'low', mood: 'calm' }).comparison, null)
  assert.equal(checkInResult({ stress: null, mood: 'worried' }, 'high').comparison, null)
  assert.deepEqual(Object.keys(checkInResult({ stress: 'low', mood: 'tired' }, 'low')), ['source', 'stress', 'mood', 'comparison'])
  assert.equal(localize('hi', 'Check in now'), 'अभी हाल बताएँ')
  assert.notEqual(localize('or', 'Private check-in'), 'Private check-in')
  assert.equal(localize('en', 'Show my check-in'), 'Show my check-in')
})

test('a focus reminder arms once and offers only inside its minute', () => {
  assert.equal(focusBlockKey({ ...timer, mode: 'countdown' }), null)
  assert.equal(focusBlockKey({ ...timer, mode: 'stopwatch', deadline: null }), null)
  assert.equal(focusBlockKey({ ...timer, status: 'paused' }), null)
  assert.equal(focusBlockKey({ ...timer, phase: 'break' }), null)
  assert.equal(focusBlockKey({ ...timer, status: 'finished', deadline: null }), null)
  assert.equal(focusBlockKey({ ...timer, started: 901000 }), null)
  assert.equal(focusBlockKey({ ...timer, started: Number.NaN }), null)
  assert.equal(focusBlockKey({ ...timer, deadline: Number.POSITIVE_INFINITY }), null)

  const minimum = { ...timer, started: 0, deadline: 5_000 + 11 * 60_000 }
  assert.equal(armReminder(minimum, { wallMs: 5_000, monoMs: 0, allowed: true })?.kind, 'armed')
  assert.equal(armReminder({ ...minimum, deadline: 5_000 + 11 * 60_000 - 1 }, { wallMs: 5_000, monoMs: 0, allowed: true }), null)
  assert.equal(armReminder(timer, context(0))?.key, focusBlockKey(timer))
  assert.equal(armReminder(timer, { ...context(0), allowed: false }), null)
  assert.equal(armReminder(timer, { wallMs: Number.NaN, monoMs: 0, allowed: true }), null)
  assert.equal(armReminder(timer, { wallMs: 1000, monoMs: Number.POSITIVE_INFINITY, allowed: true }), null)
  assert.equal(armReminder({ ...timer, mode: 'countdown' }, context(0)), null)
  assert.equal(armReminder({ ...timer, status: 'paused', deadline: null }, context(0)), null)
  assert.equal(armReminder({ mode: 'pomodoro', phase: 'focus', status: 'running' }, context(0)), null)

  const armed = armReminder(timer, context(0))
  assert.equal(advanceReminder(armed, timer, context(0)), armed)
  assert.equal(advanceReminder(armed, timer, context(599999)), armed)
  const offer = advanceReminder(armed, timer, context(600000))
  assert.equal(offer.kind, 'offer')
  assert.notEqual(offer, armed)
  assert.equal(advanceReminder(offer, timer, context(600001)), offer)
  assert.equal(advanceReminder(armed, timer, context(659999))?.kind, 'offer')
  assert.equal(advanceReminder(armed, timer, context(660000)), null)
  assert.equal(advanceReminder(armed, { ...timer, deadline: 900000 }, context(600000)), null)
  assert.equal(advanceReminder(armed, timer, context(900000)), null)
  assert.equal(advanceReminder(offer, timer, { ...context(600002), allowed: false }), null)
  assert.equal(advanceReminder(armed, timer, { wallMs: 1000 + 600000 + 5000, monoMs: 600000, allowed: true })?.kind, 'offer')
  assert.equal(advanceReminder(armed, timer, { wallMs: 1000 + 600000 + 5001, monoMs: 600000, allowed: true }), null)
  assert.equal(advanceReminder(armed, timer, { wallMs: 1000, monoMs: -1, allowed: true }), null)
  assert.equal(advanceReminder(armed, { ...timer, mode: 'stopwatch', deadline: null }, context(600000)), null)
  assert.equal(advanceReminder(armed, { ...timer, phase: 'break' }, context(600000)), null)
  assert.equal(advanceReminder({ ...armed, kind: 'offer' }, timer, context(599999)), null)
})
