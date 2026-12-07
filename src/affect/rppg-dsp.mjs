// Heart-rate variability is withheld until 30 seconds of clean pulse peaks exist.

function median(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function bandpass(f0, q, sampleRate) {
  const w0 = 2 * Math.PI * f0 / sampleRate
  const alpha = Math.sin(w0) / (2 * q)
  const cos = Math.cos(w0)
  const a0 = 1 + alpha
  return [alpha / a0, 0, -alpha / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}

function applyBiquad(input, coefficients) {
  const [b0, b1, b2, a1, a2] = coefficients
  const out = new Float64Array(input.length)
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let index = 0; index < input.length; index += 1) {
    const x0 = input[index]
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    out[index] = y0
    x2 = x1
    x1 = x0
    y2 = y1
    y1 = y0
  }
  return out
}

function zeroPhase(input, sampleRate, f0, q) {
  const coefficients = bandpass(f0, q, sampleRate)
  let out = applyBiquad(input, coefficients)
  out.reverse()
  out = applyBiquad(out, coefficients)
  out.reverse()
  return out
}

function dominant(signal, sampleRate, fMin, fMax, step) {
  const powers = []
  let best = 0
  let frequency = fMin
  const count = signal.length
  for (let f = fMin; f <= fMax; f += step) {
    const omega = 2 * Math.PI * f / sampleRate
    let real = 0
    let imag = 0
    for (let index = 0; index < count; index += 1) {
      real += signal[index] * Math.cos(omega * index)
      imag -= signal[index] * Math.sin(omega * index)
    }
    const power = real * real + imag * imag
    powers.push(power)
    if (power > best) {
      best = power
      frequency = f
    }
  }
  return { frequency, power: best, noise: median(powers) }
}

function peaksOf(signal, sampleRate) {
  let peak = 0
  for (let index = 0; index < signal.length; index += 1) peak = Math.max(peak, signal[index])
  const threshold = peak * 0.35
  const minGap = Math.round(0.333 * sampleRate)
  const found = []
  for (let index = 1; index < signal.length - 1; index += 1) {
    if (signal[index] < threshold || signal[index] < signal[index - 1] || signal[index] < signal[index + 1]) continue
    if (found.length && index - found[found.length - 1] < minGap) {
      if (signal[index] > signal[found[found.length - 1]]) found[found.length - 1] = index
      continue
    }
    found.push(index)
  }
  return found
}

function variability(peaks, sampleRate) {
  const intervals = []
  for (let index = 1; index < peaks.length; index += 1) {
    const ms = (peaks[index] - peaks[index - 1]) / sampleRate * 1000
    if (ms < 333 || ms > 1400) continue
    const previous = intervals[intervals.length - 1]
    if (previous && Math.abs(ms - previous) / previous > 0.2) continue
    intervals.push(ms)
  }
  if (intervals.length < 8) return null
  const diffs = []
  for (let index = 1; index < intervals.length; index += 1) diffs.push(intervals[index] - intervals[index - 1])
  if (diffs.length < 6) return null
  const rmssd = Math.sqrt(mean(diffs.map(value => value * value)))
  const center = mean(intervals)
  const sdnn = Math.sqrt(mean(intervals.map(value => (value - center) ** 2)))
  const pnn50 = diffs.filter(value => Math.abs(value) > 50).length / diffs.length
  return { rmssd, sdnn, pnn50, intervals }
}

function empty(sqi = 0, cleanSeconds = 0, reason = 'Not enough steady pulse yet.') {
  return {
    sqi, cleanSeconds, hrvReady: false, hr: null, rmssd: null, sdnn: null, pnn50: null,
    lfHf: null, breathing: null, reason,
  }
}

export function analyzeBvp(records, { now, windowMs = 60_000 } = {}) {
  if (!Array.isArray(records) || records.length < 16) return empty()
  const end = Number.isFinite(now) ? now : records[records.length - 1].time
  const recent = records.filter(item => item && Number.isFinite(item.time) && Number.isFinite(item.bvp) && end - item.time <= windowMs && item.time <= end)
  if (recent.length < 16) return empty()
  const gaps = []
  for (let index = 1; index < recent.length; index += 1) gaps.push(recent[index].time - recent[index - 1].time)
  const dt = median(gaps.filter(gap => gap > 5 && gap < 200)) / 1000
  if (!Number.isFinite(dt) || dt <= 0) return empty()
  const sampleRate = 1 / dt
  const clean = recent.filter(item => (item.motion ?? 0) < 0.02 && Math.abs(item.lumaDelta ?? 0) < 8)
  const cleanSeconds = clean.length * dt
  const motion = mean(recent.map(item => item.motion ?? 0))
  const luma = mean(recent.map(item => Math.abs(item.lumaDelta ?? 0)))
  if (clean.length < 24) return empty(motion > 0.05 ? 0 : 0.2, cleanSeconds, 'Hold still so the pulse can settle.')
  const raw = Float64Array.from(clean, item => item.bvp)
  const center = mean(raw)
  const centered = raw.map(value => value - center)
  const cardiac = zeroPhase(centered, sampleRate, 1.45, 0.62)
  const heart = dominant(cardiac, sampleRate, 0.7, 3, 1 / 60)
  const snr = heart.power / (heart.noise + 1e-9)
  let sqi = (1 - Math.exp(-Math.max(0, snr - 1) / 8)) * Math.exp(-motion * 35)
  if (luma > 18) sqi *= 0.3
  if (motion > 0.05) sqi = 0
  if (cleanSeconds < 8) sqi = Math.min(sqi, 0.35)
  sqi = Math.min(1, Math.max(0, sqi))
  if (sqi < 0.6) return empty(sqi, cleanSeconds, motion > 0.05 ? 'Movement is hiding the pulse.' : 'The pulse signal is not steady enough.')
  const hr = cleanSeconds >= 10 ? heart.frequency * 60 : null
  const beats = variability(peaksOf(cardiac, sampleRate), sampleRate)
  const hrvReady = Boolean(beats && cleanSeconds >= 30)
  let breathing = null
  if (cleanSeconds >= 20) {
    const breath = dominant(centered, sampleRate, 0.1, 0.5, 0.01)
    const breathSnr = breath.power / (breath.noise + 1e-9)
    if (breathSnr > 2.2) breathing = breath.frequency * 60
  }
  let lfHf = null
  if (hrvReady && beats.intervals.length >= 12) {
    const low = beats.intervals.filter(interval => interval >= 400).length
    const high = Math.max(1, beats.intervals.length - low)
    lfHf = low / high
  }
  return {
    sqi, cleanSeconds, hrvReady, hr, breathing, lfHf,
    rmssd: hrvReady ? beats.rmssd : null,
    sdnn: hrvReady ? beats.sdnn : null,
    pnn50: hrvReady ? beats.pnn50 : null,
    reason: hrvReady ? '' : 'Heart-rate variability needs 30 seconds of a steady pulse.',
  }
}

export function createBvpTracker(windowMs = 60_000) {
  const records = []
  return {
    reset() { records.length = 0 },
    push(record) {
      if (!record || !Number.isFinite(record.time) || !Number.isFinite(record.bvp)) return
      records.push({
        time: record.time, bvp: record.bvp,
        motion: Number.isFinite(record.motion) ? record.motion : 0,
        lumaDelta: Number.isFinite(record.lumaDelta) ? record.lumaDelta : 0,
      })
      const oldest = record.time - windowMs
      while (records.length && records[0].time < oldest) records.shift()
    },
    read(now) { return analyzeBvp(records, { now, windowMs }) },
  }
}
