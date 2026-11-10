export function isCurrentVoiceSegment(session, segmentId) {
  return session?.active === true && session.segment === segmentId
}

export const voiceMaxAge = 8000
const toneLabels = new Set(['happy', 'neutral', 'sad', 'angry', 'fearful', 'disgusted', 'surprised'])

export function voiceToneCandidate(result) {
  const tone = typeof result?.emotion === 'string' ? result.emotion.replace(/[<|>]/g, '').trim().toLowerCase() : ''
  return result?.hasSpeech === true && toneLabels.has(tone) ? tone : ''
}

export function createVoiceToneTracker() {
  let latest = null
  let segment = 0
  function reset() { latest = null }
  return {
    reset,
    accept(result, id, at, now) {
      if (id <= segment || now - at >= voiceMaxAge) return ''
      segment = id
      const tone = voiceToneCandidate(result)
      if (!tone) {
        reset()
        return ''
      }
      const agrees = latest?.id === id - 1 && latest.tone === tone && now - latest.at < voiceMaxAge
      latest = { id, at, tone }
      return agrees ? tone : ''
    },
  }
}
