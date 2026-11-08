const sampleRate = 20
const minimumSpanMs = 29_000
const maximumSpanMs = 120_000
const maximumSamples = 8_000
const minimumRate = 20
const maximumGapMs = 125
const windowSeconds = 1.6
const hopSeconds = 0.2
const lowHz = 0.8
const highHz = 2.5
const peakRatio = 5
const rivalRatio = 0.65
const channelToleranceHz = 0.1

function invalid(reason) {
  return { kind: 'insufficient_signal', reason }
}

function finiteSample(sample) {
  return sample && [sample.t, sample.r, sample.g, sample.b].every(Number.isFinite)
}

function validate(samples) {
  if (!Array.isArray(samples) || samples.length < 3) return 'too_short'
  if (samples.length > maximumSamples) return 'unbounded'
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]
    if (!finiteSample(sample)) return 'nonfinite'
    if (sample.r <= 0 || sample.g <= 0 || sample.b <= 0 || sample.r >= 255 || sample.g >= 255 || sample.b >= 255) return 'clipped'
    if (index === 0) continue
    const gap = sample.t - samples[index - 1].t
    if (gap < 0) return 'reordered'
    if (gap === 0) return 'duplicate'
    if (gap > maximumGapMs) return 'gap'
  }
  const span = samples.at(-1).t - samples[0].t
  if (span < minimumSpanMs) return 'too_short'
  if (span > maximumSpanMs) return 'unbounded'
  const rate = (samples.length - 1) / (span / 1000)
  if (rate < minimumRate) return 'low_cadence'
  return ''
}

function resample(samples) {
  const start = samples[0].t
  const end = samples.at(-1).t
  const step = 1000 / sampleRate
  const series = []
  let cursor = 0
  for (let time = start; time <= end + 1e-6; time += step) {
    while (cursor + 1 < samples.length && samples[cursor + 1].t < time) cursor += 1
    const left = samples[cursor]
    const right = samples[Math.min(cursor + 1, samples.length - 1)]
    const gap = right.t - left.t
    const weight = gap === 0 ? 0 : (time - left.t) / gap
    series.push({
      r: left.r + (right.r - left.r) * weight,
      g: left.g + (right.g - left.g) * weight,
      b: left.b + (right.b - left.b) * weight,
    })
  }
  return series
}

function standardDeviation(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
  return Math.sqrt(variance)
}

function posWindow(series, start, length) {
  let red = 0
  let green = 0
  let blue = 0
  for (let index = 0; index < length; index += 1) {
    red += series[start + index].r
    green += series[start + index].g
    blue += series[start + index].b
  }
  red /= length
  green /= length
  blue /= length
  if (red <= 0 || green <= 0 || blue <= 0) return null
  const first = []
  const second = []
  for (let index = 0; index < length; index += 1) {
    const sample = series[start + index]
    const rn = sample.r / red
    const gn = sample.g / green
    const bn = sample.b / blue
    first.push(gn - bn)
    second.push(gn + bn - 2 * rn)
  }
  const firstSpread = standardDeviation(first)
  const secondSpread = standardDeviation(second)
  if (firstSpread < 1e-6 || secondSpread < 1e-6) return null
  const alpha = firstSpread / secondSpread
  const mean = first.reduce((sum, value, index) => sum + value + alpha * second[index], 0) / length
  return first.map((value, index) => value + alpha * second[index] - mean)
}

function overlapPulse(series) {
  const length = Math.round(windowSeconds * sampleRate)
  const hop = Math.round(hopSeconds * sampleRate)
  const combined = new Float64Array(series.length)
  const coverage = new Uint16Array(series.length)
  let accepted = 0
  for (let start = 0; start + length <= series.length; start += hop) {
    const window = posWindow(series, start, length)
    if (!window) continue
    accepted += 1
    for (let index = 0; index < length; index += 1) {
      combined[start + index] += window[index]
      coverage[start + index] += 1
    }
  }
  if (accepted < 8) return null
  const pulse = []
  const green = []
  for (let index = 0; index < series.length; index += 1) {
    if (coverage[index] === 0) continue
    pulse.push(combined[index] / coverage[index])
    green.push(series[index].g)
  }
  if (pulse.length < series.length * 0.9) return null
  return { pulse, green }
}

function detrend(values) {
  const count = values.length
  let sumTime = 0
  let sumValue = 0
  let sumTimeTime = 0
  let sumTimeValue = 0
  for (let index = 0; index < count; index += 1) {
    sumTime += index
    sumValue += values[index]
    sumTimeTime += index * index
    sumTimeValue += index * values[index]
  }
  const denominator = count * sumTimeTime - sumTime * sumTime
  const slope = denominator === 0 ? 0 : (count * sumTimeValue - sumTime * sumValue) / denominator
  const intercept = (sumValue - slope * sumTime) / count
  return values.map((value, index) => value - (intercept + slope * index))
}

function taper(values) {
  const last = values.length - 1
  return values.map((value, index) => value * (last === 0 ? 1 : 0.5 * (1 - Math.cos(2 * Math.PI * index / last))))
}

function bandPowers(values) {
  const prepared = taper(detrend(values))
  const resolution = sampleRate / prepared.length
  const powers = []
  for (let hz = lowHz; hz <= highHz + 1e-9; hz += resolution) {
    const omega = 2 * Math.PI * hz / sampleRate
    let real = 0
    let imaginary = 0
    for (let index = 0; index < prepared.length; index += 1) {
      real += prepared[index] * Math.cos(omega * index)
      imaginary -= prepared[index] * Math.sin(omega * index)
    }
    powers.push({ hz, power: real * real + imaginary * imaginary })
  }
  return powers
}

function dominant(powers) {
  if (powers.length < 5) return null
  const sorted = [...powers].sort((left, right) => right.power - left.power)
  const peak = sorted[0]
  const median = [...powers].sort((left, right) => left.power - right.power)[Math.floor(powers.length / 2)].power
  if (!(peak.power > median * peakRatio)) return null
  const neighbor = resolutionNeighbor(powers, peak.hz)
  const rival = sorted.find(item => Math.abs(item.hz - peak.hz) > neighbor)
  if (rival && rival.power > peak.power * rivalRatio) return null
  return peak
}

function resolutionNeighbor(powers, hz) {
  const gap = powers.length > 1 ? Math.abs(powers[1].hz - powers[0].hz) : 0.05
  return gap * 1.5
}

export function estimatePulse(samples) {
  const problem = validate(samples)
  if (problem) return invalid(problem)
  const series = resample(samples)
  const overlaid = overlapPulse(series)
  if (!overlaid) return invalid('degenerate_window')
  const projected = dominant(bandPowers(overlaid.pulse))
  const green = dominant(bandPowers(overlaid.green))
  if (!projected || !green) return invalid(projected ? 'channel_disagreement' : 'no_peak')
  if (Math.abs(projected.hz - green.hz) > channelToleranceHz) return invalid('channel_disagreement')
  return { kind: 'pulse', bpm: Math.round(projected.hz * 60) }
}
