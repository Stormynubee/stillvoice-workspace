// Autonomic channels carry load. Expression and voice carry valence. Missing channels are left out, not guessed.

const gates = { rppg: 0.6, face: 0.5, voice: 0.45, hci: 0.5 }

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function clamp01(value) {
  return clamp(value, 0, 1)
}

function weighted(terms) {
  if (terms.length === 1) return terms[0].v
  const weight = terms.reduce((sum, term) => sum + term.w, 0)
  if (weight <= 0) return null
  return terms.reduce((sum, term) => sum + term.w * term.v, 0) / weight
}

function push(terms, weight, value) {
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(value)) return
  terms.push({ w: weight, v: value })
}

export function createFusionEngine() {
  const smoothing = new Map()
  const adapters = []

  function smooth(metric, terms) {
    const raw = weighted(terms)
    if (raw === null) {
      smoothing.delete(metric)
      return null
    }
    const current = smoothing.get(metric)
    const sources = [...new Set(terms.map(term => term.source))].join(',')
    const value = current?.sources === sources ? current.value + 0.25 * (raw - current.value) : raw
    smoothing.set(metric, { sources, value })
    return value
  }

  return {
    registerSensorAdapter(adapter) {
      adapters.push(adapter)
      return () => {
        const index = adapters.indexOf(adapter)
        if (index >= 0) adapters.splice(index, 1)
      }
    },
    reset() { smoothing.clear() },
    update(sample) {
      const channels = sample?.channels ?? {}
      const z = sample?.z ?? {}
      const personal = sample?.personal ?? {}
      const active = new Map()
      const reasons = []
      const stressTerms = []
      const valenceTerms = []
      const arousalTerms = []
      const scale = feature => personal[feature] === false ? 0.55 : 1
      function record(source, sqi, contribute) {
        const lists = [stressTerms, valenceTerms, arousalTerms]
        const lengths = lists.map(terms => terms.length)
        contribute()
        lists.forEach((terms, i) => {
          for (let j = lengths[i]; j < terms.length; j += 1) {
            terms[j].source = source
            active.set(source, sqi)
          }
        })
      }

      const rppg = channels.rppg
      if (rppg?.sqi >= gates.rppg) record('pulse', rppg.sqi, () => {
        if (rppg.hrvReady && z.rmssd != null) push(stressTerms, 0.36 * rppg.sqi * scale('rmssd'), clamp01((-z.rmssd - 0.8) / 1.7))
        if (z.hr != null) push(stressTerms, 0.18 * rppg.sqi * scale('hr'), clamp01((z.hr - 0.6) / 1.6))
        if (z.breathing != null) push(arousalTerms, 0.12 * rppg.sqi, clamp01((Math.abs(z.breathing) - 0.4) / 1.8))
      })
      else if (rppg?.reason) reasons.push(rppg.reason)

      const face = channels.face
      if (face?.sqi >= gates.face) record('face', face.sqi, () => {
        if (z.au4 != null) push(stressTerms, 0.2 * face.sqi * scale('au4'), clamp01((z.au4 - 0.4) / 1.8))
        if (Number.isFinite(face.valence)) push(valenceTerms, 0.62 * face.sqi * scale('valence'), clamp(face.valence, -1, 1))
        if (Number.isFinite(face.arousal)) push(arousalTerms, 0.48 * face.sqi, clamp01(face.arousal))
        if (Number.isFinite(face.asymmetry)) push(stressTerms, 0.05 * face.sqi, clamp01((face.asymmetry - 0.08) / 0.25))
      })
      else if (face?.reason) reasons.push(face.reason)

      const voice = channels.voice
      if (voice?.sqi >= gates.voice) record('voice', voice.sqi, () => {
        if (Number.isFinite(voice.arousal)) {
          push(arousalTerms, 0.34 * voice.sqi, clamp01(voice.arousal))
          if (z.vocalArousal != null) push(stressTerms, 0.12 * voice.sqi * scale('vocalArousal'), clamp01((z.vocalArousal - 0.5) / 1.6))
        }
      })
      else if (voice?.reason) reasons.push(voice.reason)

      const hci = channels.hci
      if (hci?.sqi >= gates.hci) record('typing', hci.sqi, () => {
        if (z.typingErr != null) push(stressTerms, 0.16 * hci.sqi * scale('typingErr'), clamp01((z.typingErr - 0.4) / 1.8))
        if (z.pointerJitter != null) push(stressTerms, 0.06 * hci.sqi, clamp01((z.pointerJitter - 0.4) / 1.8))
      })
      else if (hci?.reason) reasons.push(hci.reason)

      for (const adapter of adapters) {
        const extra = adapter(sample)
        if (!extra || !(extra.sqi >= 0.6) || !Number.isFinite(extra.stress)) continue
        record(extra.id || 'sensor', extra.sqi, () => push(stressTerms, 0.15 * extra.sqi, clamp01(extra.stress)))
      }

      const load = smooth('load', stressTerms)
      const valence = smooth('valence', valenceTerms)
      const arousal = smooth('arousal', arousalTerms)
      const ready = active.size > 0
      const label = !ready ? 'Insufficient signal' : load === null ? 'Signals available' : load >= 0.55 ? 'Elevated load' : 'Load cue available'
      const personalCount = Object.values(personal).filter(Boolean).length
      const confidence = ready ? clamp01([...active.values()].reduce((sum, sqi) => sum + sqi, 0) / active.size
        * (personalCount ? 1 : 0.75)) : 0

      return {
        status: ready ? 'ok' : 'insufficient_signal',
        label,
        shortLabel: ready ? label : 'Signal low',
        stress: load === null ? null : load * 100,
        valence,
        arousal,
        confidence,
        active: [...active.keys()],
        reason: ready ? '' : reasons[0] || 'Turn on a sensor with a clear signal.',
      }
    },
  }
}
