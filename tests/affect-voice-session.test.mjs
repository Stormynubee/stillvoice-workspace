import assert from 'node:assert/strict'
import test from 'node:test'
import { createVoiceToneTracker, isCurrentVoiceSegment, voiceMaxAge } from '../src/affect/voice-session.mjs'

test('voice inference applies only to its active, newest capture segment', () => {
  const session = { active: true, segment: 1 }
  assert.equal(isCurrentVoiceSegment(session, 1), true)
  session.segment = 2
  assert.equal(isCurrentVoiceSegment(session, 1), false)
  assert.equal(isCurrentVoiceSegment(session, 2), true)
  session.active = false
  assert.equal(isCurrentVoiceSegment(session, 2), false)
})

test('voice tone needs recent agreement from consecutive usable speech segments', () => {
  const tracker = createVoiceToneTracker()
  const accept = (id, emotion, hasSpeech = true, delay = 100) => tracker.accept({ emotion, hasSpeech }, id, id * 1000, id * 1000 + delay)
  assert.equal(accept(1, '<|happy|>'), '')
  assert.equal(accept(1, 'happy'), '', 'a duplicate is not agreement')
  assert.equal(accept(2, 'happy'), 'happy')
  assert.equal(accept(3, 'angry'), '', 'conflict clears the previous label')
  assert.equal(accept(4, 'angry', false), '')
  assert.equal(accept(5, 'angry'), '')
  assert.equal(accept(6, 'unrecognized'), '')
  assert.equal(accept(7, 'angry'), '')
  assert.equal(accept(8, 'angry', true, voiceMaxAge), '')
  assert.equal(accept(9, 'angry'), '', 'expired or skipped segments do not establish agreement')
  assert.equal(accept(10, 'angry'), 'angry')
  tracker.reset()
  assert.equal(accept(11, 'angry'), '')
  assert.equal(tracker.accept({ emotion: 'angry', hasSpeech: true }, 12, 30_000, 30_100), '', 'a long silence clears agreement')
})
