import { voiceMaxAge } from './voice-session.mjs'

const faceToVoice = new Map([
  ['anger', 'angry'], ['disgust', 'disgusted'], ['fear', 'fearful'],
  ['happiness', 'happy'], ['neutral', 'neutral'], ['sadness', 'sad'], ['surprise', 'surprised'],
])

// Keep only the two latest observations from inside the spoken part of the
// clip. Don't reach back past ambiguity or borrow an expression from a pause.
export function expressionsDuringSpeech(samples, { start, end }) {
  return samples.filter(sample => sample.at >= start && sample.at <= end).slice(-2)
}

function nearFaceLead(scores, tone) {
  const [first, second] = scores ?? []
  if (!first || !second || first.score < 0.35 || second.score < 0.25 || first.score - second.score > 0.10) return false
  return [first, second].some(({ label, score }) => score >= 0.25 && faceToVoice.get(label) === tone)
}

export function pitchDelivery(span) {
  if (!Number.isFinite(span) || span < 0) return ''
  if (span >= 4) return 'varied'
  if (span <= 1.5) return 'steady'
  return ''
}

export function combineAffectCues({ face, faceAvailable = Boolean(face), faceDuringSpeech = [], voice, now }) {
  const recent = voice?.hasSpeech === true && now >= voice.at && now - voice.at < voiceMaxAge ? voice : null
  const paired = faceAvailable && recent ? faceDuringSpeech.at(-1) : null
  if (paired?.expression && faceToVoice.get(paired.expression) === recent.candidate) {
    return { kind: 'agreement', label: recent.candidate }
  }
  if (paired?.expression && recent.emotion) {
    return { kind: 'mixed', face: paired.expression, voice: recent.emotion }
  }
  // The repeated voice label can resolve a close facial tie, but cannot add
  // a class the face model didn't support or override an established lead.
  if (paired && !face && recent.emotion && faceDuringSpeech.length >= 2 &&
    faceDuringSpeech.every(sample => !sample.expression && nearFaceLead(sample.scores, recent.emotion))) {
    return { kind: 'voice-assisted', label: recent.emotion }
  }
  if (face && recent?.emotion) return { kind: 'separate', face, voice: recent.emotion }
  if (face) {
    const delivery = paired && pitchDelivery(recent.pitchSpan)
    return { kind: 'face', label: face, speech: Boolean(recent), ...(delivery ? { delivery } : {}) }
  }
  if (recent?.emotion) return { kind: 'voice', label: recent.emotion }
  if (recent) return { kind: 'speech' }
  return null
}
