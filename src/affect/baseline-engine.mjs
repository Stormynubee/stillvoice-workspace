// Personal baselines store running mean and variance only. No images, audio, or typed text.

export const buckets = ['morning', 'afternoon', 'evening']
export const hciFeatures = new Set(['typingErr', 'itdMean', 'pointerJitter'])

export const priors = {
  hr: { mean: 74, sd: 11 },
  rmssd: { mean: 42, sd: 18 },
  sdnn: { mean: 50, sd: 20 },
  breathing: { mean: 15, sd: 4 },
  au4: { mean: 0.12, sd: 0.1 },
  valence: { mean: 0.05, sd: 0.35 },
  arousal: { mean: 0.35, sd: 0.18 },
  blinkRate: { mean: 16, sd: 8 },
  vocalArousal: { mean: 0.3, sd: 0.18 },
  vocalJitter: { mean: 0.012, sd: 0.008 },
  typingErr: { mean: 0.06, sd: 0.05 },
  itdMean: { mean: 280, sd: 120 },
  pointerJitter: { mean: 180, sd: 140 },
}

export function circadianBucket(date = new Date()) {
  const hour = date.getHours()
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'afternoon'
  return 'evening'
}

export function affectStorageKey(recoveryId = '') {
  return 'stillvoice.affect.v1' + (recoveryId ? '.recovery.' + recoveryId : '')
}

function emptyStat() {
  return { mean: 0, m2: 0, count: 0 }
}

function cleanStat(value) {
  if (!value || !Number.isFinite(value.mean) || !Number.isFinite(value.m2) || !Number.isInteger(value.count) || value.count < 0) return emptyStat()
  return { mean: value.mean, m2: Math.max(0, value.m2), count: Math.min(value.count, 100_000) }
}

function featureKey(feature, task) {
  if (hciFeatures.has(feature)) return (task || 'other') + ':' + feature
  // Shorter pitch windows and period-change statistics are not comparable to the old voice baselines.
  if (feature === 'vocalArousal') return feature + ':v3'
  if (feature === 'vocalJitter') return feature + ':v2'
  // These statistics used a mixture of model values and heuristic fallbacks in v1.
  if (feature === 'valence' || feature === 'arousal') return feature + ':v2'
  return feature
}

function blankModel() {
  return Object.fromEntries(buckets.map(bucket => [bucket, {}]))
}

export function createBaseline(saved) {
  const model = blankModel()
  for (const bucket of buckets) {
    const source = saved?.buckets?.[bucket]
    if (!source || typeof source !== 'object') continue
    for (const [key, stat] of Object.entries(source)) {
      if (typeof key === 'string' && key.length < 40) model[bucket][key] = cleanStat(stat)
    }
  }

  function statFor(bucket, feature, task) {
    return model[bucket]?.[featureKey(feature, task)] ?? null
  }

  return {
    observe({ bucket, feature, value, neutral, task = 'other' }) {
      if (neutral !== true || !buckets.includes(bucket) || !Number.isFinite(value) || !(feature in priors)) return false
      const key = featureKey(feature, task)
      const stat = model[bucket][key] ?? emptyStat()
      const count = stat.count + 1
      const delta = value - stat.mean
      const mean = stat.mean + delta / count
      model[bucket][key] = { mean, m2: stat.m2 + delta * (value - mean), count }
      return true
    },
    z(bucket, feature, value, task = 'other') {
      const stat = statFor(bucket, feature, task)
      if (!stat || stat.count < 8 || !Number.isFinite(value)) return null
      const variance = stat.count > 1 ? stat.m2 / (stat.count - 1) : 0
      const z = (value - stat.mean) / (Math.sqrt(variance) + 1e-6)
      return Math.min(4, Math.max(-4, z))
    },
    reset() {
      for (const bucket of buckets) model[bucket] = {}
    },
    toJSON() {
      return { version: 1, buckets: model }
    },
  }
}

export function resolveZ(baseline, bucket, feature, value, task = 'other') {
  const personal = baseline?.z(bucket, feature, value, task)
  if (personal !== null && personal !== undefined) return { z: personal, personal: true }
  const prior = priors[feature]
  if (!prior || !Number.isFinite(value)) return { z: null, personal: false }
  return { z: Math.min(4, Math.max(-4, (value - prior.mean) / (prior.sd + 1e-6))), personal: false }
}

export function loadAffectStore(raw) {
  let parsed = null
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw } catch { parsed = null }
  const toggles = {
    cameraVision: parsed?.toggles?.cameraVision === true,
    cameraRppg: parsed?.toggles?.cameraRppg === true,
    voiceTone: parsed?.toggles?.voiceTone === true,
    typingRhythm: parsed?.toggles?.typingRhythm === true,
  }
  return {
    toggles,
    showTray: parsed?.showTray === true,
    baseline: createBaseline(parsed?.baseline),
  }
}

export function saveAffectStore({ toggles, showTray, baseline }) {
  return JSON.stringify({
    version: 1,
    toggles,
    showTray: showTray === true,
    baseline: baseline.toJSON(),
  })
}
