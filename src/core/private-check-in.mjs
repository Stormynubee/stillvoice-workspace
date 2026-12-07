const stressValues = ['low', 'moderate', 'high']
const moodValues = ['calm', 'focused', 'okay', 'worried', 'frustrated', 'tired', 'other']
const stressIndex = new Map(stressValues.map((value, index) => [value, index]))
const moodIndex = new Set(moodValues)
const tenMinutes = 10 * 60_000
const elevenMinutes = 11 * 60_000
const clockSkew = 5_000

function ownFields(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const fields = Object.keys(value)
  return fields.length === 2 && fields.includes('stress') && fields.includes('mood') ? value : null
}

function finiteClock(wallMs, monoMs) {
  return Number.isFinite(wallMs) && Number.isFinite(monoMs) && wallMs >= 0 && monoMs >= 0
}

function reminderRecord(reminder) {
  if (!reminder || (reminder.kind !== 'armed' && reminder.kind !== 'offer')) return null
  if (typeof reminder.key !== 'string' || !reminder.key) return null
  if (!Number.isFinite(reminder.wallStart) || !Number.isFinite(reminder.monoStart)) return null
  return reminder
}

export function checkInResult(report, previousStress = null) {
  const fields = ownFields(report)
  if (!fields) return null
  const { stress, mood } = fields
  if (stress !== null && !stressIndex.has(stress)) return null
  if (mood !== null && !moodIndex.has(mood)) return null
  if (stress === null && mood === null) return null
  const earlier = stressIndex.has(previousStress) ? previousStress : null
  const comparison = stress === null || earlier === null ? null
    : stressIndex.get(stress) < stressIndex.get(earlier) ? 'lower'
    : stressIndex.get(stress) > stressIndex.get(earlier) ? 'higher' : 'same'
  return { source: 'self_report', stress, mood, comparison }
}

export function focusBlockKey(timer) {
  if (!timer || timer.mode !== 'pomodoro' || timer.phase !== 'focus' || timer.status !== 'running') return null
  const { started, deadline } = timer
  if (!Number.isFinite(started) || !Number.isFinite(deadline) || !(started < deadline)) return null
  return started + ':' + deadline
}

export function armReminder(timer, { wallMs, monoMs, allowed } = {}) {
  if (allowed !== true || !finiteClock(wallMs, monoMs)) return null
  const key = focusBlockKey(timer)
  if (!key || !(timer.deadline - wallMs >= elevenMinutes)) return null
  return { kind: 'armed', key, wallStart: wallMs, monoStart: monoMs }
}

export function advanceReminder(reminder, timer, { wallMs, monoMs, allowed } = {}) {
  const armed = reminderRecord(reminder)
  if (!armed || allowed !== true || !finiteClock(wallMs, monoMs)) return null
  const key = focusBlockKey(timer)
  if (!key || key !== armed.key || !(wallMs < timer.deadline) || monoMs < armed.monoStart) return null
  const wallElapsed = wallMs - armed.wallStart
  const monoElapsed = monoMs - armed.monoStart
  if (Math.abs(wallElapsed - monoElapsed) > clockSkew) return null
  if (monoElapsed >= elevenMinutes) return null
  if (monoElapsed < tenMinutes) return armed.kind === 'armed' ? armed : null
  return armed.kind === 'offer' ? armed : { ...armed, kind: 'offer' }
}
