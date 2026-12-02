// Prosody is computed from the waveform. Words are not required and are not kept here.

const pitchRange = { fMin: 50, fMax: 650 }
const minimumLevel = 0.0015
// A clip can average below the per-frame gate because it includes pauses.
const minimumClipLevel = 0.0005
const clamp01 = value => Math.min(1, Math.max(0, value))

function rms(samples, start, end) {
  let sum = 0
  for (let index = start; index < end; index += 1) sum += samples[index] * samples[index]
  return Math.sqrt(sum / Math.max(1, end - start))
}

function downsample(samples) {
  const count = Math.floor(samples.length / 2)
  const out = new Float32Array(count)
  for (let index = 0; index < count; index += 1) out[index] = (samples[index * 2] + samples[index * 2 + 1]) * 0.5
  return out
}

export function estimateF0(samples, sampleRate, { fMin, fMax } = pitchRange) {
  if (!samples || samples.length < 64 || sampleRate < 1000) return { f0: 0, confidence: 0 }
  const tauMax = Math.min(Math.floor(samples.length / 2) - 1, Math.ceil(sampleRate / fMin) + 1)
  if (tauMax <= sampleRate / fMax + 2) return { f0: 0, confidence: 0 }
  const difference = new Float64Array(tauMax + 1)
  const limit = samples.length - tauMax
  for (let tau = 1; tau <= tauMax; tau += 1) {
    let sum = 0
    for (let index = 0; index < limit; index += 4) {
      const delta = samples[index] - samples[index + tau]
      sum += delta * delta
    }
    difference[tau] = sum
  }
  const normalized = new Float64Array(tauMax + 1)
  normalized[0] = 1
  let running = 0
  for (let tau = 1; tau <= tauMax; tau += 1) {
    running += difference[tau]
    normalized[tau] = running > 0 ? difference[tau] * tau / running : 1
  }
  // Start below the supported range so a higher note isn't mistaken for a
  // lower octave when its first period falls before the pitch search window.
  let tau = 2
  while (tau <= tauMax && normalized[tau] > 0.25) tau += 1
  if (tau > tauMax) return { f0: 0, confidence: 0 }
  while (tau + 1 <= tauMax && normalized[tau + 1] < normalized[tau]) tau += 1
  if (tau === tauMax) return { f0: 0, confidence: 0 }
  const left = normalized[tau - 1]
  const center = normalized[tau]
  const right = normalized[tau + 1]
  const denom = 2 * center - left - right
  const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (right - left) / (2 * denom))) : 0
  const period = tau + shift
  const f0 = sampleRate / period
  if (!Number.isFinite(f0) || f0 < fMin * 0.99 || f0 > fMax * 1.01) return { f0: 0, confidence: 0 }
  return { f0: Math.min(fMax, Math.max(fMin, f0)), confidence: Math.max(0, 1 - center) }
}

function tiltOf(samples, sampleRate) {
  const bands = [150, 300, 600, 1200, 2400, 4000].filter(frequency => frequency < sampleRate / 2)
  const points = []
  for (const frequency of bands) {
    const omega = 2 * Math.PI * frequency / sampleRate
    let real = 0
    let imag = 0
    const step = Math.max(1, Math.floor(samples.length / 1024))
    for (let index = 0; index < samples.length; index += step) {
      real += samples[index] * Math.cos(omega * index)
      imag -= samples[index] * Math.sin(omega * index)
    }
    points.push({ x: frequency, y: Math.log(real * real + imag * imag + 1e-8) })
  }
  const mx = mean(points.map(point => point.x))
  const my = mean(points.map(point => point.y))
  let num = 0
  let den = 0
  for (const point of points) {
    num += (point.x - mx) * (point.y - my)
    den += (point.x - mx) ** 2
  }
  return den ? num / den : 0
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function pitchSpanOf(pitches, hopSeconds) {
  // Use sustained voiced windows and ignore the tails, which often contain
  // octave errors or unstable starts and ends of syllables.
  if (pitches.length * hopSeconds < 0.4) return null
  const sorted = [...pitches].sort((a, b) => a - b)
  const last = sorted.length - 1
  return 12 * Math.log2(sorted[Math.ceil(last * 0.9)] / sorted[Math.floor(last * 0.1)])
}

// Make a quiet clip easier for the local VAD and recognizer to hear. The input
// meter and pitch calculations still use the original capture.
export function normalizeSpeechClip(samples) {
  const level = rms(samples, 0, samples.length)
  if (!Number.isFinite(level) || level < minimumClipLevel || level >= 0.03) return samples
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  const gain = Math.min(8, 0.03 / level, 0.98 / peak)
  return gain > 1 ? samples.map(sample => sample * gain) : samples
}

export function measureProsody(samples, sampleRate) {
  const quiet = { sqi: 0, f0: null, pitchSpan: null, f0Std: null, jitter: null, shimmer: null, loudness: 0, tilt: 0, arousal: null, reason: 'Not enough voiced sound to measure pitch.' }
  if (!samples || samples.length < sampleRate * 0.3) return quiet
  const level = rms(samples, 0, samples.length)
  if (!Number.isFinite(level) || level < minimumClipLevel) return quiet
  const halfRate = Math.round(sampleRate / 2)
  const compact = sampleRate >= 15000 ? downsample(samples) : samples
  const rate = sampleRate >= 15000 ? halfRate : sampleRate
  const window = Math.min(compact.length, Math.round(rate * 0.05))
  const hop = Math.max(1, Math.round(window / 2))
  const pitches = []
  const amplitudes = []
  const confidence = []
  const periodChanges = []
  let previousPeriod = null
  const pitchLevel = Math.max(minimumLevel, level * 0.25)
  for (let start = 0; start + window <= compact.length; start += hop) {
    const frame = compact.subarray(start, start + window)
    const amplitude = rms(frame, 0, frame.length)
    amplitudes.push(amplitude)
    const pitch = amplitude >= pitchLevel ? estimateF0(frame, rate) : null
    if (pitch?.confidence >= 0.75 && pitch.f0 >= pitchRange.fMin && pitch.f0 <= pitchRange.fMax) {
      pitches.push(pitch.f0)
      confidence.push(pitch.confidence)
      const period = 1 / pitch.f0
      if (previousPeriod !== null) periodChanges.push(Math.abs(period - previousPeriod) / previousPeriod)
      previousPeriod = period
    } else {
      previousPeriod = null
    }
  }
  if (pitches.length < 4) return { ...quiet, loudness: level }
  const f0 = median(pitches)
  const f0Std = Math.sqrt(mean(pitches.map(value => (value - f0) ** 2)))
  const jitter = periodChanges.length ? median(periodChanges) : null
  let shimmer = 0
  for (let index = 1; index < amplitudes.length; index += 1) shimmer += Math.abs(amplitudes[index] - amplitudes[index - 1])
  shimmer /= Math.max(1, amplitudes.length - 1) * Math.max(1e-6, mean(amplitudes))
  const sqi = clamp01(0.55 * mean(confidence) + 0.45 * pitches.length / amplitudes.length)
  const arousal = clamp01((f0Std / Math.max(8, f0 * 0.08)) * 0.45 + Math.min(1, level / 0.08) * 0.35 + Math.min(1, (jitter ?? 0) / 0.04) * 0.2)
  return {
    sqi, f0, pitchSpan: sqi >= 0.6 ? pitchSpanOf(pitches, hop / rate) : null,
    f0Std, jitter, shimmer, loudness: level, tilt: tiltOf(compact, rate), arousal,
    reason: '',
  }
}

export function createSpeechSegmenter({ sampleRate = 16_000, minMs = 240, maxMs = 4000, hangMs = 360, onSegment } = {}) {
  const minSamples = Math.round(sampleRate * 0.3)
  const maxSamples = Math.max(minSamples, Math.round(sampleRate * maxMs / 1000))
  let chunks = []
  let samples = 0
  let voiced = 0
  let silence = 0
  let open = false
  let noise = minimumLevel / 3

  function reset() {
    chunks = []
    samples = 0
    voiced = 0
    silence = 0
    open = false
  }

  function close() {
    if (voiced >= minMs && samples >= minSamples) {
      const tail = Math.max(0, silence - 160) / 1000 * sampleRate
      const joined = new Float32Array(Math.max(minSamples, samples - Math.round(tail)))
      let offset = 0
      for (const chunk of chunks) {
        const remaining = joined.length - offset
        if (remaining <= 0) break
        const used = chunk.subarray(0, remaining)
        joined.set(used, offset)
        offset += used.length
      }
      const timing = { durationMs: samples / sampleRate * 1000, trailingMs: silence }
      reset()
      onSegment?.(joined, timing)
      return
    }
    reset()
  }

  function push(frame) {
    if (!frame?.length) return
    for (let offset = 0; offset < frame.length;) {
      const chunk = frame.subarray(offset, offset + maxSamples - samples)
      offset += chunk.length
      const frameMs = chunk.length / sampleRate * 1000
      const level = rms(chunk, 0, chunk.length)
      if (!Number.isFinite(level)) continue
      const threshold = Math.max(minimumLevel, Math.min(0.012, noise * 3))
      if (level >= threshold) {
        open = true
        silence = 0
        voiced += frameMs
        chunks.push(Float32Array.from(chunk))
        samples += chunk.length
      } else if (open) {
        silence += frameMs
        chunks.push(Float32Array.from(chunk))
        samples += chunk.length
        if (silence >= hangMs) close()
      } else {
        noise += 0.08 * (level - noise)
      }
      if (samples >= maxSamples) close()
    }
  }
  return { reset, push }
}

