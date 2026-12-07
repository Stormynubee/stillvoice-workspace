const MAX_GAP = 185
const BILATERAL_GRACE_MS = 115
const STEADY_OPEN_MS = 145
const REOPEN_MS = 45
const zero = Object.freeze({ holding: false, progress: 0, activate: false })
const sides = ['left', 'right']
const quantile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)]
const validEyes = eyes => eyes && sides.every(side => Number.isFinite(eyes[side]) && eyes[side] >= 0 && eyes[side] <= 1)

export function eyesOpen(eyes, profile) {
  return Boolean(validEyes(eyes) && validEyes(profile?.open) && sides.every(side => eyes[side] <= profile.open[side]))
}

export function noteOpenSample(frames, eyes, time) {
  if (!validEyes(eyes) || !Number.isFinite(time)) return []
  const last = frames?.at(-1)
  const kept = last && time > last.time && time - last.time <= MAX_GAP ? frames : []
  kept.push({ left: eyes.left, right: eyes.right, time })
  return kept.length > 24 ? kept.slice(-24) : kept
}

export function fitOpenBaseline(frames) {
  if (!Array.isArray(frames) || frames.length < 8) return null
  let last = null
  const values = { left: [], right: [] }
  for (const sample of frames) {
    if (!validEyes(sample) || !Number.isFinite(sample.time)) return null
    if (last !== null && (sample.time <= last || sample.time - last > MAX_GAP)) return null
    last = sample.time
    for (const side of sides) values[side].push(sample[side])
  }
  if (last - frames[0].time < 450) return null
  const open = {}
  for (const side of sides) {
    const low = quantile(values[side], .15)
    const high = quantile(values[side], .85)
    const peak = Math.max(...values[side])
    if (high - low > .16 || peak - low > .18) return null
    open[side] = Math.min(.97, high + .14)
  }
  return validEyes(open) ? { open } : null
}

export function acceptBlinkCalibration(natural, intentional) {
  const profile = fitBlinkCalibration(natural, intentional)
  const last = intentional?.at(-1)
  const previous = intentional?.at(-2)
  if (!profile || !eyesOpen(last, profile)) return null
  if (previous && (!Number.isFinite(previous.time) || !Number.isFinite(last.time)
    || last.time <= previous.time || last.time - previous.time > MAX_GAP)) return null
  return profile
}

export function validBlinkProfile(profile) {
  return Boolean(profile && validEyes(profile.open) && validEyes(profile.closed)
    && sides.every(side => profile.closed[side] - profile.open[side] >= .10)
    && Number.isFinite(profile.minHold) && profile.minHold >= 220 && profile.minHold <= 650
    && Number.isFinite(profile.maxHold) && profile.maxHold > profile.minHold && profile.maxHold <= 1050)
}

function closedRuns(frames, profile) {
  let open = false
  let start = null
  let last = null
  const durations = []
  for (const sample of frames) {
    if (!validEyes(sample) || !Number.isFinite(sample.time)) {
      start = last = null
      open = false
      continue
    }
    if (last !== null && (sample.time - last > MAX_GAP || sample.time <= last)) {
      start = null
      open = false
    }
    last = sample.time
    if (eyesOpen(sample, profile)) {
      if (start !== null) durations.push(sample.time - start)
      start = null
      open = true
    } else if (open && sides.every(side => sample[side] >= profile.closed[side])) {
      start ??= sample.time
    }
  }
  return durations
}

export function fitBlinkCalibration(natural, intentional) {
  const baseline = natural.filter(validEyes)
  if (baseline.length < 15) return null
  const low = Object.fromEntries(sides.map(side => [side, quantile(baseline.map(frame => frame[side]), .45)]))
  const closed = intentional.filter(frame => validEyes(frame) && sides.every(side => frame[side] - low[side] >= .28))
  if (closed.length < 7) return null
  const high = Object.fromEntries(sides.map(side => [side, quantile(closed.map(frame => frame[side]), .62)]))
  const level = fraction => Object.fromEntries(sides.map(side => [side, low[side] + fraction * (high[side] - low[side])]))
  const profile = { open: level(.27), closed: level(.71) }
  const ordinary = closedRuns(natural, profile)
  const deliberate = closedRuns(intentional, profile).filter(duration => duration >= 230 && duration <= 900)
  if (deliberate.length < 2) return null
  profile.minHold = Math.max(220, Math.max(0, ...ordinary) + 85)
  if (Math.min(...deliberate) - profile.minHold < 50) return null
  profile.maxHold = Math.min(1050, Math.max(700, Math.max(...deliberate) + 270))
  return validBlinkProfile(profile) ? profile : null
}

export function createBlinkController(profile) {
  let previous = null
  let target = null
  let steadyAt = null
  let uncertainAt = null
  let closedAt = null
  let reopenedAt = null

  function reset() {
    previous = target = steadyAt = uncertainAt = closedAt = reopenedAt = null
  }

  function beginOpen(now) {
    steadyAt = now
    uncertainAt = closedAt = reopenedAt = null
  }

  return {
    reset,
    holding: () => closedAt !== null,
    update(eyes, hit, time) {
      if (!hit || !validEyes(eyes) || !Number.isFinite(time)) {
        reset()
        return zero
      }
      if (hit !== target || (previous !== null && (time <= previous || time - previous > MAX_GAP))) reset()
      target = hit
      previous = time

      if (eyesOpen(eyes, profile)) {
        if (closedAt === null) {
          if (uncertainAt !== null || steadyAt === null) beginOpen(time)
          return zero
        }
        if (reopenedAt === null) {
          const duration = time - closedAt
          if (duration < profile.minHold || duration > profile.maxHold) {
            beginOpen(time)
            return zero
          }
          reopenedAt = time
          return { holding: true, progress: 1, activate: false }
        }
        if (time - reopenedAt >= REOPEN_MS) {
          beginOpen(time)
          return { holding: false, progress: 1, activate: true }
        }
        return { holding: true, progress: 1, activate: false }
      }
      if (steadyAt === null || reopenedAt !== null) {
        reset()
        return zero
      }
      if (sides.every(side => eyes[side] >= profile.closed[side])) {
        if (time - steadyAt < STEADY_OPEN_MS || (uncertainAt !== null && time - uncertainAt > BILATERAL_GRACE_MS)) {
          reset()
          return zero
        }
        closedAt ??= time
        uncertainAt = null
      } else {
        uncertainAt ??= time
        if (time - uncertainAt > BILATERAL_GRACE_MS) {
          reset()
          return zero
        }
      }
      if (closedAt !== null && time - closedAt > profile.maxHold) {
        reset()
        return zero
      }
      return closedAt === null ? zero
        : { holding: true, progress: Math.min(1, (time - closedAt) / profile.minHold), activate: false }
    },
  }
}
