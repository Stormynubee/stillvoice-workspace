export const DEFAULT_DWELL_MS = 700
export const TRACKING_TIMEOUT_MS = 250
export const ORDINARY_CLOSURE_MS = 400
export const DWELL_TIMES = Object.freeze([400, 500, 700, 1000, 1400, 1800, 2200])

export function classifyTracking({ latencyMs, detectorMs, hasPoint, hasEyes, hasFeatures, requiresEyes, requiresFeatures }) {
  const slow = !Number.isFinite(detectorMs) || detectorMs > TRACKING_TIMEOUT_MS
  if (!hasPoint) {
    return slow
      ? { status: 'slow', signal: 'slow', preview: false, select: false }
      : { status: 'seeking', signal: 'seeking', preview: false, select: false }
  }
  if (slow || !Number.isFinite(latencyMs) || latencyMs > TRACKING_TIMEOUT_MS) {
    return { status: slow ? 'slow' : 'seeking', signal: slow ? 'slow' : 'seeking', preview: slow, select: false }
  }
  if (requiresEyes && !hasEyes) return { status: 'active', signal: 'eyes', preview: true, select: false }
  if (requiresFeatures && !hasFeatures) return { status: 'active', signal: 'iris', preview: true, select: false }
  return { status: 'active', signal: 'ready', preview: true, select: true }
}

export function dwellProfile(saved) {
  return {
    workspace: DWELL_TIMES.includes(saved?.workspace) ? saved.workspace : DEFAULT_DWELL_MS,
    typing: DWELL_TIMES.includes(saved?.typing) ? saved.typing : null,
    editing: DWELL_TIMES.includes(saved?.editing) ? saved.editing : 1000,
  }
}

export function dwellTime(profile, kind) {
  if (kind === 'typing') return profile.typing ?? profile.workspace
  if (kind === 'editing') return profile.editing
  return profile.workspace
}

export function createDwellController(maxGap = Infinity) {
  let currentTarget = null
  let enteredAt = 0
  let holdDuration
  let lastUpdate = -Infinity
  let activated = false
  let frozenAt = null
  let pauseSeenAt = null

  function reset() {
    currentTarget = null
    lastUpdate = -Infinity
    activated = false
    frozenAt = null
    pauseSeenAt = null
  }

  return {
    reset,
    update(target, time, duration, options = {}) {
      const dwellPaused = options.paused === true
      if (!target || !Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) {
        reset()
        return { progress: 0, activate: false }
      }
      if (dwellPaused) {
        if (!currentTarget || target !== currentTarget || time - (pauseSeenAt ?? lastUpdate) > maxGap) {
          reset()
          return { progress: 0, activate: false }
        }
        frozenAt ??= time
        pauseSeenAt = time
        if (activated) return { progress: 1, activate: false }
        return { progress: Math.min(1, (frozenAt - enteredAt) / holdDuration), activate: false }
      }
      if (frozenAt !== null) {
        enteredAt += Math.max(0, time - frozenAt)
        lastUpdate = time
        frozenAt = null
        pauseSeenAt = null
      }

      if (target !== currentTarget || time - lastUpdate > maxGap) {
        currentTarget = target
        enteredAt = time
        activated = false
      } else if (!activated && duration !== holdDuration) {
        enteredAt = time
      }

      holdDuration = duration
      lastUpdate = time
      if (activated) return { progress: 1, activate: false }
      const progress = Math.min(1, (time - enteredAt) / duration)
      const activate = progress === 1 && !activated
      activated = activate
      return { progress, activate }
    },
  }
}

export function createMotionArming(minimumMotion = 0.04) {
  let start = null
  let armed = false
  return {
    reset() {
      start = null
      armed = false
    },
    update(position) {
      start ??= position
      armed ||= Math.hypot(position.x - start.x, position.y - start.y) >= minimumMotion
      return armed
    },
  }
}

export function previewRect(width, height, videoWidth, videoHeight) {
  if (!width || !height || !videoWidth || !videoHeight) return null

  const scale = Math.min(width / videoWidth, height / videoHeight)
  const scaledWidth = Math.min(width, videoWidth * scale)
  const scaledHeight = Math.min(height, videoHeight * scale)

  return {
    x: (width - scaledWidth) / 2,
    y: (height - scaledHeight) / 2,
    width: scaledWidth,
    height: scaledHeight,
  }
}

const clamp = (value) => Math.max(0, Math.min(1, value))

export function mapMotionPoint(point, center, mode, mirror, gain = 1) {
  const scale = (mode === 'face' ? 5 : 2.6) * gain
  const direction = mirror ? -1 : 1
  return {
    x: clamp(0.5 + (point.x - center.x) * scale * direction),
    y: clamp(0.5 + (point.y - center.y) * scale),
  }
}

export function keyboardAction(key, uppercase) {
  if (key === 'space' || key === 'backspace' || key === 'undo') return { type: key }
  return { type: 'insert', text: uppercase ? key.toUpperCase() : key }
}
