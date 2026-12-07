import assert from 'node:assert/strict'
import test from 'node:test'
import { createExpressionTracker, expressionMaxAge, rankExpressionScores } from '../src/affect/emotion-scores.mjs'

test('facial expression scores are ranked and remain separate from stress readings', () => {
  const scores = rankExpressionScores([0.03, 0.02, 0.01, 0.04, 0.1, 0.7, 0.08, 0.02])
  assert.equal(scores[0].label, 'neutral')
  assert.equal(scores[0].score, 0.7)
  assert.equal(scores.length, 8)
  assert.deepEqual(rankExpressionScores([]), [])
  assert.deepEqual(rankExpressionScores(null), [])
})

const happy = [0, 0, 0, 0, 0.9, 0.1, 0, 0]
const sad = [0, 0, 0, 0, 0.1, 0, 0.9, 0]

test('malformed distributions never surface synthetic partial scores', () => {
  for (const bad of [[...happy, 0], Array(8), Array(8).fill(0), Array(8).fill(1), [...happy.slice(0, 7), Infinity],
    [...happy.slice(0, 7), '0'], [...happy.slice(0, 7), -0.1]]) {
    assert.deepEqual(rankExpressionScores(bad), [])
  }
  assert.equal(rankExpressionScores(new Float32Array(happy)).length, 8)
  assert.equal(rankExpressionScores(happy).filter(({ score }) => score === 0).length, 6)
})

test('expression scores smooth once per fresh result and abstain for close or unstable leads', () => {
  const tracker = createExpressionTracker()
  const accept = (probs, at) => tracker.accept({ probs, valence: Infinity, arousal: -0.5 }, at, at + 20)
  const first = accept(happy, 0)
  assert.equal(first.expression, '')
  assert.equal(first.valence, null)
  assert.equal(first.arousal, 0.25)
  assert.equal(tracker.read(200), first)
  assert.equal(accept(happy, 400).expression, 'happiness')
  const changing = accept(sad, 800)
  assert.equal(changing.expression, '')
  assert.equal(changing.expressionScores[0].score, 0.5)
  assert.equal(accept(happy, 1200).expression, '')
  assert.equal(accept([0, 0, 0, 0, 0.53, 0.47, 0, 0], 1600).expression, '')
  assert.equal(tracker.read(1600 + expressionMaxAge), null)
  assert.equal(tracker.accept({ probs: happy }, 1600, 1600 + expressionMaxAge), null)
  assert.equal(accept(happy, 4000).expression, '')
  assert.equal(accept([], 4400), null)
  assert.equal(tracker.read(4500), null)
})
