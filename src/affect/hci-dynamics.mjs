// Typing rhythm uses key codes and timestamps only. Characters are never accepted or stored.

const windowMs = 60_000

export function keyKind(code) {
  if (code === 'Backspace' || code === 'Delete') return 'backspace'
  if (typeof code === 'string' && (/^(Key|Digit|Numpad)/.test(code) || code === 'Space')) return 'char'
  return 'nav'
}

export function taskClass(appId) {
  if (appId === 'write' || appId === 'typing') return 'write'
  if (appId === 'terminal') return 'terminal'
  if (appId === 'study' || appId === 'reader' || appId === 'flashcards') return 'study'
  return 'other'
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function quartile(sorted, ratio) {
  const index = (sorted.length - 1) * ratio
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return sorted[lower]
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower)
}

function rhythmHz(times) {
  if (times.length < 8) return null
  const start = times[0]
  const end = times[times.length - 1]
  const span = (end - start) / 1000
  if (span < 2) return null
  const rate = 10
  const bins = Math.floor(span * rate)
  if (bins < 16) return null
  const signal = new Float64Array(bins)
  for (const time of times) {
    const index = Math.min(bins - 1, Math.floor((time - start) / 1000 * rate))
    signal[index] += 1
  }
  let best = 0
  let frequency = 0
  for (let f = 0.4; f <= 6; f += 0.1) {
    const omega = 2 * Math.PI * f / rate
    let real = 0
    let imag = 0
    for (let index = 0; index < bins; index += 1) {
      real += signal[index] * Math.cos(omega * index)
      imag -= signal[index] * Math.sin(omega * index)
    }
    const power = real * real + imag * imag
    if (power > best) {
      best = power
      frequency = f
    }
  }
  return frequency || null
}

export function createTypingDynamics() {
  let task = 'other'
  const downs = new Map()
  const taps = []
  const holds = []
  const chars = []
  const corrections = []
  const speeds = []
  let lastPoint = null

  function prune(now) {
    const oldest = now - windowMs
    while (taps.length && taps[0] < oldest) taps.shift()
    while (holds.length && holds[0].time < oldest) holds.shift()
    while (chars.length && chars[0] < oldest) chars.shift()
    while (corrections.length && corrections[0] < oldest) corrections.shift()
    while (speeds.length && speeds[0].time < oldest) speeds.shift()
  }

  return {
    setTask(next) { task = taskClass(next) },
    noteDown(time, code) {
      if (!Number.isFinite(time) || typeof code !== 'string') return
      const kind = keyKind(code)
      if (kind === 'nav') return
      downs.set(code, time)
      if (kind === 'char') {
        taps.push(time)
        chars.push(time)
      } else corrections.push(time)
      prune(time)
    },
    noteUp(time, code) {
      if (!Number.isFinite(time) || typeof code !== 'string') return
      const started = downs.get(code)
      downs.delete(code)
      if (Number.isFinite(started) && time >= started && time - started < 2000) holds.push({ time, duration: time - started })
      prune(time)
    },
    notePointer(time, x, y) {
      if (![time, x, y].every(Number.isFinite)) return
      if (lastPoint && time > lastPoint.time && time - lastPoint.time < 80) {
        const speed = Math.hypot(x - lastPoint.x, y - lastPoint.y) / ((time - lastPoint.time) / 1000)
        speeds.push({ time, speed })
      }
      lastPoint = { time, x, y }
      prune(time)
    },
    snapshot(now = taps.at(-1) ?? 0) {
      prune(now)
      const recentTyping = now - (taps.at(-1) ?? -Infinity) < 5000
      const recentPointer = now - (speeds.at(-1)?.time ?? -Infinity) < 5000
      const intervals = []
      for (let index = 1; index < taps.length; index += 1) {
        const gap = taps[index] - taps[index - 1]
        if (gap >= 40 && gap <= 2000) intervals.push(gap)
      }
      const sorted = [...intervals].sort((a, b) => a - b)
      const pointer = speeds.map(item => item.speed).filter(speed => speed > 0)
      const pointerMean = pointer.length ? mean(pointer) : 0
      const pointerJitter = pointer.length > 3
        ? Math.sqrt(mean(pointer.map(speed => (speed - pointerMean) ** 2)))
        : 0
      const activePointerMs = speeds.length > 1 ? speeds[speeds.length - 1].time - speeds[0].time : 0
      const hasTyping = recentTyping && chars.length >= 25
      const hasPointer = recentPointer && activePointerMs >= 3000 && pointer.length > 3
      const sqi = Math.min(1, (hasTyping ? chars.length / 40 : 0) + (hasPointer ? 0.35 : 0))
      return {
        task,
        sqi,
        count: chars.length,
        corrections: corrections.length,
        typingErr: hasTyping ? corrections.length / chars.length : null,
        itdMean: hasTyping && sorted.length ? mean(sorted) : null,
        itdIqr: sorted.length >= 4 ? quartile(sorted, 0.75) - quartile(sorted, 0.25) : null,
        holdMean: holds.length ? mean(holds.map(item => item.duration)) : null,
        rhythmHz: rhythmHz(taps),
        pointerJitter: hasPointer ? pointerJitter : null,
        reason: sqi > 0 ? '' : 'Typing rhythm needs a little more activity.',
      }
    },
  }
}
