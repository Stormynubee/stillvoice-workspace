export const expressionClasses = Object.freeze([
  'anger', 'contempt', 'disgust', 'fear', 'happiness', 'neutral', 'sadness', 'surprise',
])

export function rankExpressionScores(probabilities) {
  if (!validScores(probabilities)) return []
  return Array.from(probabilities, (score, index) => ({
    label: expressionClasses[index],
    score,
  })).sort((left, right) => right.score - left.score)
}

function validScores(scores) {
  if ((!Array.isArray(scores) && !ArrayBuffer.isView(scores)) || scores.length !== expressionClasses.length) return false
  let total = 0
  for (const score of scores) {
    if (!Number.isFinite(score) || score < 0 || score > 1) return false
    total += score
  }
  return Math.abs(total - 1) < 0.02
}

// Display heuristics, not calibrated confidence thresholds.
export const expressionMaxAge = 1800
const clearLead = ([first, second]) => first.score >= 0.35 && first.score - second.score >= 0.12 ? first.label : ''
const relative = value => Number.isFinite(value) && value >= -1 && value <= 1 ? value : null

export function createExpressionTracker() {
  let state = null
  let smoothed = null
  let previousLead = ''
  function reset() {
    state = null
    smoothed = null
    previousLead = ''
  }
  function read(now) {
    if (state && now - state.at >= expressionMaxAge) reset()
    return state
  }
  return {
    reset,
    read,
    accept(result, at, now) {
      if (!Number.isFinite(at) || !Number.isFinite(now) || at > now || now - at >= expressionMaxAge) return null
      read(now)
      if (state && at <= state.at) return null
      const ranked = rankExpressionScores(result?.probs)
      if (result?.unavailable || !ranked.length) {
        reset()
        return null
      }
      const lead = clearLead(ranked)
      smoothed = Array.from(result.probs, (score, i) => smoothed ? (smoothed[i] + score) / 2 : score)
      const expressionScores = rankExpressionScores(smoothed)
      const expression = lead && lead === previousLead && lead === clearLead(expressionScores) ? lead : ''
      previousLead = lead
      const arousal = relative(result.arousal)
      state = {
        at, expression, expressionScores, frameScores: ranked,
        valence: relative(result.valence), arousal: arousal === null ? null : (arousal + 1) / 2,
      }
      return state
    },
  }
}
