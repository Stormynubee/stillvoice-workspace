export const DEFAULT_DWELL_MS = 700
export const TRACKING_TIMEOUT_MS = 250

export function createDwellController(maxGap = Infinity) {
  let currentTarget = null
  let enteredAt = 0
  let lastUpdate = -Infinity
  let activated = false

  function reset() {
    currentTarget = null
    lastUpdate = -Infinity
    activated = false
  }

  return {
    reset,
    update(target, time, duration) {
      if (!target) {
        reset()
        return { progress: 0, activate: false }
      }

      if (target !== currentTarget || time - lastUpdate > maxGap) {
        currentTarget = target
        enteredAt = time
        activated = false
      }

      lastUpdate = time
      const progress = Math.min(1, (time - enteredAt) / duration)
      const activate = progress === 1 && !activated
      activated ||= activate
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
