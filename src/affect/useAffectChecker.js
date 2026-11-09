import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  affectStorageKey, circadianBucket, loadAffectStore, resolveZ, saveAffectStore,
} from './baseline-engine.mjs'
import { createBvpTracker } from './rppg-dsp.mjs'
import { createFacialTracker } from './facial-cues.mjs'
import { createFusionEngine } from './fusion-engine.mjs'
import { createTypingDynamics, taskClass } from './hci-dynamics.mjs'
import { createExpressionTracker, expressionMaxAge, rankExpressionScores } from './emotion-scores.mjs'
import { createSpeechSegmenter, measureProsody, normalizeSpeechClip } from './voice-prosody.mjs'
import { faceBounds } from './frame-crops.mjs'
import { normalizedAudioLevel } from './audio-level.mjs'
import { createVoiceToneTracker, isCurrentVoiceSegment, voiceMaxAge, voiceToneCandidate } from './voice-session.mjs'
import { combineAffectCues, expressionsDuringSpeech } from './combined-cue.mjs'
import { startAudioFrames } from '../voice/audio-capture.js'

const phases = [
  { id: 'rest', seconds: 30, label: 'Resting baseline', sensors: ['cameraVision', 'cameraRppg'] },
  { id: 'voice', seconds: 15, label: 'Voice baseline', sensors: ['voiceTone'] },
  { id: 'typing', seconds: 15, label: 'Typing baseline', sensors: ['typingRhythm'] },
]

const frameMaxAge = 750
const faceSqiGate = 0.5
const noLocalPacks = { fer: false, voice: false, rppg: false }

function imageNet(rgb) {
  const count = rgb.length / 3
  const out = new Float32Array(rgb.length)
  const mean = [0.485, 0.456, 0.406]
  const std = [0.229, 0.224, 0.225]
  for (let index = 0; index < count; index += 1) {
    out[index] = (rgb[index * 3] - mean[0]) / std[0]
    out[count + index] = (rgb[index * 3 + 1] - mean[1]) / std[1]
    out[count * 2 + index] = (rgb[index * 3 + 2] - mean[2]) / std[2]
  }
  return out
}

function crop(video, points, size) {
  if (!video || video.readyState < 2 || !video.videoWidth) return null
  const bounds = faceBounds(points, video.videoWidth, video.videoHeight)
  if (!bounds) return null
  const canvas = crop.surface ??= document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(video, bounds.x, bounds.y, bounds.size, bounds.size, 0, 0, size, size)
  const image = context.getImageData(0, 0, size, size)
  const rgb = new Float32Array(size * size * 3)
  let luma = 0
  for (let index = 0; index < size * size; index += 1) {
    const red = image.data[index * 4]
    const green = image.data[index * 4 + 1]
    const blue = image.data[index * 4 + 2]
    rgb[index * 3] = red / 255
    rgb[index * 3 + 1] = green / 255
    rgb[index * 3 + 2] = blue / 255
    luma += 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  return { bounds, rgb, luma: luma / (size * size) }
}

export function useAffectChecker({ media, app, awake, locked, microphoneId, microphoneLease, recoveryId }) {
  const stored = useRef(null)
  if (!stored.current) {
    let raw = null
    try { raw = localStorage.getItem(affectStorageKey(recoveryId)) } catch { raw = null }
    stored.current = loadAffectStore(raw)
  }
  const [toggles, setToggles] = useState(stored.current.toggles)
  const [showTray, setShowTrayState] = useState(stored.current.showTray)
  const [reading, setReading] = useState(null)
  const [channels, setChannels] = useState(null)
  const [packs, setPacks] = useState(null)
  const [faceModelCheck, setFaceModelCheck] = useState('')
  const [voiceBlocked, setVoiceBlocked] = useState('')
  const [voiceCapture, setVoiceCapture] = useState('off')
  const [voiceReadback, setVoiceReadback] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [preview, setPreview] = useState(false)
  const [calibration, setCalibration] = useState(null)
  const [selfReport, setSelfReport] = useState(null)
  const [mismatchUntil, setMismatchUntil] = useState(0)
  const [hidden, setHidden] = useState(false)
  const baseline = useRef(stored.current.baseline)
  const fusion = useRef(null)
  if (!fusion.current) fusion.current = createFusionEngine()
  const faceTracker = useRef(null)
  if (!faceTracker.current) faceTracker.current = createFacialTracker()
  const pulse = useRef(null)
  if (!pulse.current) pulse.current = createBvpTracker()
  const pulseAt = useRef(-Infinity)
  const typing = useRef(null)
  if (!typing.current) typing.current = createTypingDynamics()
  const cameraBorrowed = useRef({ mode: false, enabled: false })
  const vision = useRef(null)
  const faceNow = useRef(null)
  const expressionTracker = useRef(null)
  if (!expressionTracker.current) expressionTracker.current = createExpressionTracker()
  const expressionHistory = useRef([])
  const readbackHold = useRef(null)
  const voiceNow = useRef(null)
  const voiceSequence = useRef(0)
  const observedVoiceSequence = useRef(0)
  const live = useRef({})
  const togglesRef = useRef(toggles)
  togglesRef.current = toggles
  const bridge = globalThis.stillvoiceDesktop
  const wantCamera = toggles.cameraVision || toggles.cameraRppg
  const cameraRequested = wantCamera || (preview && app === 'affect')
  const eligible = awake && !locked && !hidden
  const cameraLive = eligible && media.enabled && media.status === 'live' && media.mode !== 'hand' && media.mode !== 'off'
  live.current = { toggles, app, eligible, cameraLive, calibration, mismatchUntil, selfReport, showTray, voiceBlocked, faceModelCheck }

  function persist() {
    try {
      localStorage.setItem(affectStorageKey(recoveryId), saveAffectStore({
        toggles: togglesRef.current, showTray: live.current.showTray, baseline: baseline.current,
      }))
    } catch { /* A full disk should not interrupt the reflection. */ }
  }

  function setToggle(name, value) {
    setToggles(current => {
      const next = { ...current, [name]: value === true }
      togglesRef.current = next
      return next
    })
  }

  // Keep the workspace's own narration out of the microphone-to-model path.
  function pauseVoiceForReadback() {
    if (readbackHold.current) return false
    const hold = {}
    readbackHold.current = hold
    setVoiceReadback(true)
    return () => {
      if (readbackHold.current !== hold || hold.timer) return
      hold.timer = setTimeout(() => {
        readbackHold.current = null
        setVoiceReadback(false)
      }, 350)
    }
  }

  useEffect(() => () => {
    clearTimeout(readbackHold.current?.timer)
    readbackHold.current = null
  }, [])

  async function retryFaceModel() {
    if (!bridge?.affectStatus || !bridge?.affectInferFace) {
      setFaceModelCheck('desktop-required')
      return
    }
    setFaceModelCheck('checking')
    try {
      const status = await bridge.affectStatus()
      if (!status?.fer) {
        setPacks(status)
        setFaceModelCheck('missing')
        return
      }
      const probe = await bridge.affectInferFace(new Float32Array(3 * 224 * 224).buffer)
      if (probe?.unavailable || rankExpressionScores(probe?.probs).length !== 8) {
        setFaceModelCheck('failed')
        return
      }
      setPacks(current => ({ ...current, ...status, fer: true }))
      setFaceModelCheck('ready')
    } catch {
      setFaceModelCheck('failed')
    }
  }

  function setShowTray(value) {
    setShowTrayState(value === true)
    live.current.showTray = value === true
    persist()
  }

  useEffect(() => { persist() }, [toggles])

  useEffect(() => {
    let current = true
    bridge?.affectStatus?.().then(status => { if (current && status) setPacks(status) }).catch(() => {})
    return () => { current = false }
  }, [bridge])

  useEffect(() => {
    if (packs?.fer !== false || !toggles.cameraVision || !eligible || !bridge?.affectInferFace) return undefined
    let active = true
    const timer = setTimeout(() => { if (active) void retryFaceModel() }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [packs?.fer, toggles.cameraVision, eligible, bridge])

  useEffect(() => {
    const onHide = () => setHidden(document.hidden || !document.hasFocus())
    onHide()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('blur', onHide)
    window.addEventListener('focus', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('blur', onHide)
      window.removeEventListener('focus', onHide)
    }
  }, [])

  useEffect(() => {
    if (app !== 'affect' && preview) setPreview(false)
  }, [app, preview])

  useEffect(() => {
    const usable = cameraRequested && awake && !locked && !hidden
    const borrowedCamera = cameraBorrowed.current
    if (!usable) {
      if (borrowedCamera.mode && media.mode === 'monitor') media.setMode('off')
      if (borrowedCamera.enabled && media.enabled) media.setEnabled(false)
      cameraBorrowed.current = { mode: false, enabled: false }
      return
    }
    if (media.mode === 'hand') {
      return undefined
    }
    if (media.mode === 'off') {
      borrowedCamera.mode = true
      media.setMode('monitor')
    }
    if (!media.enabled) {
      borrowedCamera.enabled = true
      media.setEnabled(true)
    }
    return undefined
  }, [cameraRequested, awake, locked, hidden, media.mode, media.enabled, media.setMode, media.setEnabled])

  useLayoutEffect(() => {
    if (!wantCamera || !cameraLive || typeof media.subscribeVision !== 'function') return undefined
    const tracker = faceTracker.current
    const expressions = expressionTracker.current
    let active = true
    let pending = null
    let lastInference = -Infinity
    const dropExpression = () => {
      pending = null
      lastInference = -Infinity
      expressions.reset()
      expressionHistory.current = []
      setChannels(current => current?.face || current?.combined
        ? { ...current, face: null, combined: null } : current)
    }
    const unsubscribe = media.subscribeVision(frame => {
      if (!active || !live.current.cameraLive) return
      vision.current = frame
      if (!frame?.points) {
        if (faceNow.current?.at != null) {
          tracker.reset()
          dropExpression()
        }
        faceNow.current = { sqi: null, reason: 'Looking for a face.' }
        return
      }
      const sample = crop(frame.video, frame.points, 36)
      const prior = faceNow.current
      const now = performance.now()
      if (prior?.at != null && now - prior.at >= frameMaxAge) {
        tracker.reset()
        dropExpression()
      }
      const cues = tracker.update({ ...frame, areaRatio: sample?.bounds.areaRatio, luma: sample?.luma })
      if (!sample) cues.sqi = 0
      faceNow.current = { ...cues, at: now }
      if (cues.sqi < faceSqiGate) {
        if (pending || Number.isFinite(lastInference)) dropExpression()
        return
      }
      if (!togglesRef.current.cameraVision || live.current.faceModelCheck === 'checking'
        || !bridge?.affectInferFace || pending || now - lastInference < 400) return
      const face = crop(frame.video, frame.points, 224)
      if (!face) return
      const request = {}
      pending = request
      lastInference = now
      void bridge.affectInferFace(imageNet(face.rgb).buffer).then(result => {
        if (!active || pending !== request || !live.current.cameraLive || !togglesRef.current.cameraVision) return
        const received = performance.now()
        const current = faceNow.current
        if (document.hidden || !document.hasFocus() || !current || current.sqi < faceSqiGate
          || received - current.at >= frameMaxAge || received - now >= expressionMaxAge) return
        if (result?.unavailable) {
          setPacks(current => current?.fer === false ? current : { ...current, fer: false })
        }
        const expression = expressions.accept(result, now, received)
        if (expression) {
          const history = expressionHistory.current
          history.push({ at: expression.at, expression: expression.expression, scores: expression.frameScores })
          while (history[0]?.at < received - voiceMaxAge - 4000) history.shift()
          setPacks(current => current?.fer === true ? current : { ...current, fer: true })
          setFaceModelCheck(current => current === 'missing' || current === 'failed' ? 'ready' : current)
        } else {
          expressionHistory.current = []
        }
      }).catch(() => {}).finally(() => {
        if (pending === request) pending = null
      })
    })
    return () => {
      active = false
      unsubscribe()
      vision.current = null
      faceNow.current = null
      tracker.reset()
      expressions.reset()
      expressionHistory.current = []
    }
  }, [wantCamera, cameraLive, toggles.cameraVision, media.mode, media.sourceId, media.subscribeVision, bridge])

  useEffect(() => {
    if (!toggles.cameraRppg || !cameraLive || !bridge?.affectStepRppg) return undefined
    const tracker = pulse.current
    let stop = false
    let last = 0
    let pending = null
    let previousLuma = null
    let raf
    const reset = () => {
      tracker.reset()
      pulseAt.current = -Infinity
      pending = null
      previousLuma = null
      last = 0
      void bridge?.affectReset?.('rppg').catch(() => {})
    }
    const loop = now => {
      if (stop) return
      raf = requestAnimationFrame(loop)
      const face = faceNow.current
      if (!live.current.cameraLive || !face || !(face.sqi >= faceSqiGate) || now - face.at >= frameMaxAge) {
        if (last || pending) reset()
        return
      }
      if (pending || now - last < 33) return
      // The worker accepts at most a quarter-second between pulse frames.
      if (last && now - last > 250) reset()
      const frame = vision.current
      if (!frame?.points) return
      const sample = crop(frame.video, frame.points, 36)
      if (!sample || !bridge?.affectStepRppg) return
      const dt = last ? (now - last) / 1000 : 1 / 30
      last = now
      const motion = face.motion
      const lumaDelta = previousLuma === null ? 0 : sample.luma - previousLuma
      previousLuma = sample.luma
      const request = {}
      pending = request
      void bridge.affectStepRppg(sample.rgb.buffer, dt).then(result => {
        if (!stop && pending === request && live.current.cameraLive && performance.now() - now < frameMaxAge
          && Number.isFinite(result?.bvp)) {
          tracker.push({ time: now, bvp: result.bvp, motion, lumaDelta })
          pulseAt.current = now
        }
      }).catch(() => {}).finally(() => {
        if (pending === request) pending = null
      })
    }
    raf = requestAnimationFrame(loop)
    void bridge?.affectPrepare?.('rppg').catch(() => {})
    return () => { stop = true; cancelAnimationFrame(raf); reset() }
  }, [toggles.cameraRppg, cameraLive, media.mode, media.sourceId, bridge])

  useLayoutEffect(() => {
    if (!toggles.voiceTone || !eligible || voiceReadback) {
      setVoiceBlocked('')
      setVoiceCapture(voiceReadback && toggles.voiceTone ? 'paused' : 'off')
      setMicLevel(0)
      voiceNow.current = null
      setChannels(current => current?.voice || current?.combined
        ? { ...current, voice: null, combined: null } : current)
      return undefined
    }
    const release = microphoneLease?.acquire?.('affect')
    if (!release) {
      setVoiceBlocked('The microphone is in use by dictation or a voice command.')
      setVoiceCapture('busy')
      setMicLevel(0)
      return undefined
    }
    const signal = new AbortController()
    const session = { active: true, stream: null, segment: 0, released: false, track: null }
    const tones = createVoiceToneTracker()
    const usable = () => session.active && !readbackHold.current && live.current.eligible && togglesRef.current.voiceTone
      && !document.hidden && document.hasFocus()
    let lastLevelAt = 0
    const releaseMic = () => {
      if (session.released) return
      session.released = true
      release()
    }
    const stopTracks = () => session.stream?.getTracks().forEach(track => track.stop())
    const onDisconnect = () => {
      if (!session.active) return
      session.active = false
      signal.abort()
      stopTracks()
      releaseMic()
      voiceNow.current = null
      fusion.current.reset()
      setReading(null)
      setChannels(current => current?.voice || current?.combined ? { ...current, voice: null, combined: null } : current)
      setMicLevel(0)
      setVoiceCapture('unavailable')
      setVoiceBlocked('The microphone disconnected. Turn Voice tone off and on to retry.')
    }
    setVoiceBlocked('')
    setVoiceCapture('requesting')
    setMicLevel(0)
    const segmenter = createSpeechSegmenter({
      onSegment: (samples, timing) => {
        if (!usable()) return
        const segmentId = ++session.segment
        const at = performance.now()
        const prosody = measureProsody(samples, 16_000)
        const awaiting = Boolean(bridge?.affectInferVoice)
        voiceNow.current = {
          ...prosody, at, segmentId, awaiting, sequence: ++voiceSequence.current,
          speechWindow: { start: at - timing.durationMs, end: at - timing.trailingMs },
          faceHistory: expressionHistory.current,
        }
        if (!awaiting) {
          tones.reset()
          return
        }
        // Pitch tracking can fail on valid speech. Send the clip to speech
        // detection regardless of pitch quality, using gain only for the model.
        const clip = normalizeSpeechClip(samples)
        const finish = result => {
          const now = performance.now()
          if (!usable() || !isCurrentVoiceSegment(session, segmentId) || voiceNow.current?.segmentId !== segmentId
            || now - at >= voiceMaxAge) return
          if (result?.unavailable) {
            setPacks(current => current?.voice === false ? current : { ...current, voice: false })
          } else if (typeof result?.hasSpeech === 'boolean') {
            setPacks(current => current?.voice === true ? current : { ...current, voice: true })
          }
          const emotion = tones.accept(result, segmentId, at, now)
          voiceNow.current = {
            ...voiceNow.current, awaiting: false, hasSpeech: result?.hasSpeech, emotion,
            candidate: voiceToneCandidate(result),
            ...(result?.hasSpeech !== true ? {
              f0: null, pitchSpan: null, sqi: null, arousal: null, jitter: null,
              reason: result?.hasSpeech === false ? 'No speech in this moment.' : '',
            } : {}),
          }
        }
        void bridge.affectInferVoice(clip.buffer).then(finish, () => finish(null))
      },
    })
    void (async () => {
      try {
        const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        if (microphoneId) audio.deviceId = { exact: microphoneId }
        const stream = await navigator.mediaDevices.getUserMedia({ audio, video: false })
        if (!session.active || signal.signal.aborted) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        session.stream = stream
        session.track = stream.getAudioTracks()[0]
        session.track?.addEventListener('ended', onDisconnect, { once: true })
        setVoiceCapture('starting')
        await startAudioFrames(stream, samples => {
          if (!usable()) return
          const now = performance.now()
          if (now - lastLevelAt >= 100) {
            lastLevelAt = now
            setMicLevel(normalizedAudioLevel(samples))
          }
          segmenter.push(samples)
        }, signal.signal)
        if (!session.active) return
        setVoiceBlocked('')
        setVoiceCapture('live')
        void bridge?.affectPrepare?.('voice').catch(() => {})
      } catch {
        if (session.active) {
          session.active = false
          signal.abort()
          stopTracks()
          releaseMic()
          voiceNow.current = null
          setMicLevel(0)
          setVoiceCapture('unavailable')
          setVoiceBlocked('The microphone could not start for voice tone. Check access and try again.')
        }
      }
    })()
    const stopFromWorkspace = () => {
      if (session.active) setToggle('voiceTone', false)
    }
    window.addEventListener('stillvoice:stop-microphone', stopFromWorkspace)
    return () => {
      session.active = false
      window.removeEventListener('stillvoice:stop-microphone', stopFromWorkspace)
      signal.abort()
      session.track?.removeEventListener('ended', onDisconnect)
      stopTracks()
      releaseMic()
      voiceNow.current = null
      setMicLevel(0)
      setVoiceCapture('off')
    }
  }, [toggles.voiceTone, eligible, voiceReadback, microphoneId, microphoneLease, bridge])

  const typingTask = toggles.typingRhythm ? taskClass(app) : null
  useLayoutEffect(() => {
    if (!toggles.typingRhythm || !eligible) return undefined
    const dynamics = typing.current
    dynamics.setTask(typingTask)
    const down = event => {
      if (!live.current.eligible || !live.current.toggles.typingRhythm || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.target?.matches?.('input[type="password"]')) return
      dynamics.noteDown(performance.now(), event.code)
    }
    const up = event => {
      if (live.current.eligible && live.current.toggles.typingRhythm) dynamics.noteUp(performance.now(), event.code)
    }
    const move = event => {
      if (!live.current.eligible || !live.current.toggles.typingRhythm || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return
      dynamics.notePointer(performance.now(), event.clientX, event.clientY)
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('pointermove', move)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('pointermove', move)
      typing.current = createTypingDynamics()
    }
  }, [toggles.typingRhythm, eligible, typingTask])

  const cameraSource = wantCamera && cameraLive ? media.sourceId : null
  const cameraMode = wantCamera && cameraLive ? media.mode : null
  const voiceSource = toggles.voiceTone ? microphoneId : null
  useLayoutEffect(() => {
    fusion.current.reset()
    setReading(null)
    setChannels(null)
  }, [eligible, toggles, cameraSource, cameraMode, voiceSource, typingTask])

  useEffect(() => {
    if (!eligible || !Object.values(toggles).some(Boolean)) return undefined
    const timer = setInterval(() => {
      const now = performance.now()
      const state = live.current
      if (!state.eligible || document.hidden || !document.hasFocus()) return
      const bucket = circadianBucket(new Date())
      const task = taskClass(state.app)
      const geometry = state.toggles.cameraVision && state.cameraLive ? faceNow.current : null
      const face = geometry?.at != null && now - geometry.at >= frameMaxAge ? null : geometry
      const expression = face?.sqi >= faceSqiGate ? expressionTracker.current.read(now) : null
      const pulseRead = state.toggles.cameraRppg && state.cameraLive && now - pulseAt.current < frameMaxAge
        ? pulse.current.read(now) : null
      const latestVoice = state.toggles.voiceTone && now - voiceNow.current?.at < voiceMaxAge ? voiceNow.current : null
      const voice = latestVoice?.awaiting ? null : latestVoice
      const combined = combineAffectCues({
        face: expression?.expression,
        faceAvailable: Boolean(expression),
        faceDuringSpeech: voice && voice.faceHistory === expressionHistory.current
          ? expressionsDuringSpeech(voice.faceHistory, voice.speechWindow) : [],
        voice, now,
      })
      const typed = state.toggles.typingRhythm ? typing.current.snapshot(now) : null
      const valence = expression?.valence ?? null
      const arousal = expression?.arousal ?? null
      const values = {
        hr: pulseRead?.hr, rmssd: pulseRead?.rmssd, breathing: pulseRead?.breathing,
        au4: face?.au4, valence, arousal, blinkRate: face?.blinkRate,
        vocalArousal: voice?.arousal, vocalJitter: voice?.jitter,
        typingErr: typed?.typingErr, itdMean: typed?.itdMean, pointerJitter: typed?.pointerJitter,
      }
      const z = {}
      const personal = {}
      for (const [feature, value] of Object.entries(values)) {
        if (!Number.isFinite(value)) continue
        const resolved = resolveZ(baseline.current, bucket, feature, value, task)
        z[feature] = resolved.z
        personal[feature] = resolved.personal
      }
      const result = fusion.current.update({
        now, z, personal,
        channels: {
          rppg: pulseRead,
          face: face ? { ...face, valence, arousal } : null,
          voice: voice ?? (state.toggles.voiceTone ? { sqi: 0, reason: state.voiceBlocked || 'Waiting for a little speech.' } : null),
          hci: typed,
        },
      })
      const allow = featureSqi => state.mismatchUntil <= Date.now() && featureSqi >= 0.6 && (state.calibration || result.stress === null || result.stress < 30)
      if (allow(face?.sqi ?? 0)) {
        for (const feature of ['au4', 'valence', 'arousal', 'blinkRate']) {
          if (Number.isFinite(values[feature])) baseline.current.observe({ bucket, feature, value: values[feature], neutral: true, task })
        }
      }
      if (allow(pulseRead?.sqi ?? 0)) {
        for (const feature of ['hr', 'rmssd', 'breathing']) {
          if (Number.isFinite(values[feature])) baseline.current.observe({ bucket, feature, value: values[feature], neutral: true, task })
        }
      }
      if (allow(voice?.sqi ?? 0) && voice.sequence !== observedVoiceSequence.current) {
        observedVoiceSequence.current = voice.sequence
        for (const feature of ['vocalArousal', 'vocalJitter']) {
          if (Number.isFinite(values[feature])) baseline.current.observe({ bucket, feature, value: values[feature], neutral: true, task })
        }
      }
      if (state.mismatchUntil <= Date.now() && (typed?.sqi ?? 0) >= 0.5 && (state.calibration || result.stress === null || result.stress < 30)) {
        for (const feature of ['typingErr', 'itdMean', 'pointerJitter']) {
          if (Number.isFinite(values[feature])) baseline.current.observe({ bucket, feature, value: values[feature], neutral: true, task })
        }
      }
      if (state.calibration) {
        setCalibration(current => {
          if (!current) return current
          const phase = phases[current.index]
          const ready = phase.sensors.filter(name => state.toggles[name]).every(name => {
            if (name === 'cameraVision') return (face?.sqi ?? 0) >= 0.6
            if (name === 'cameraRppg') return (pulseRead?.sqi ?? 0) >= 0.6
            if (name === 'voiceTone') return (voice?.sqi ?? 0) >= 0.45
            return (typed?.sqi ?? 0) >= 0.5
          })
          const elapsed = current.elapsed + (ready ? 1 : 0)
          if (elapsed < phase.seconds) return { ...current, elapsed }
          let index = current.index + 1
          while (index < phases.length && !phases[index].sensors.some(name => state.toggles[name])) index += 1
          if (index >= phases.length) return null
          return { index, elapsed: 0 }
        })
      }
      const reported = { low: 25, moderate: 50, high: 78 }[state.selfReport]
      const comparison = Number.isFinite(reported) && result.stress !== null
        ? Math.abs(result.stress - reported) < 18 ? 'The sensor load is close to what you reported.'
          : result.stress > reported ? 'The sensors read more load than you reported.'
            : 'The sensors read less load than you reported.'
        : ''
      setReading({ ...result, comparison, bucket })
      setChannels({
        combined,
        face: face ? {
          sqi: face.sqi, detail: face.reason || '',
          expression: expression?.expression || '',
          expressionScores: expression?.expressionScores ?? [],
        } : null,
        rppg: pulseRead ? {
          sqi: pulseRead.cleanSeconds > 0 ? pulseRead.sqi : null,
          detail: pulseRead?.hr ? Math.round(pulseRead.hr) + ' bpm' + (pulseRead.hrvReady ? ' · variability ready' : ' · variability needs 30 s') : pulseRead?.reason || '',
          cleanSeconds: pulseRead?.cleanSeconds ?? 0,
        } : null,
        voice: latestVoice ? {
          sqi: voice?.sqi, detail: voice?.reason || '',
          emotion: voice?.emotion || '',
          candidate: voice?.candidate || '',
          f0: voice?.hasSpeech ? voice.f0 : null,
          pitchSpan: voice?.hasSpeech ? voice.pitchSpan : null,
          awaiting: latestVoice.awaiting,
          hasSpeech: latestVoice.hasSpeech,
        } : null,
        typing: typed ? { sqi: typed.sqi > 0 ? typed.sqi : null, detail: typed.reason || (typed.sqi ? task + ' rhythm' : '') } : null,
      })
      if (Math.round(now / 1000) % 10 === 0) persist()
    }, 1000)
    return () => clearInterval(timer)
  }, [eligible, toggles])

  useEffect(() => () => { bridge?.affectStop?.() }, [bridge])

  function startCalibration() {
    const index = phases.findIndex(phase => phase.sensors.some(name => togglesRef.current[name]))
    if (index < 0) return
    setCalibration({ index, elapsed: 0 })
  }

  function resetBaseline() {
    baseline.current.reset()
    fusion.current.reset()
    setCalibration(null)
    persist()
  }

  const phase = calibration ? phases[calibration.index] : null
  return {
    toggles, setToggle, showTray, setShowTray, reading, channels, voiceBlocked, paused: !eligible,
    packs: packs ?? (bridge?.affectStatus ? null : noLocalPacks),
    desktopModelsAvailable: Boolean(bridge?.affectStatus && bridge?.affectInferFace),
    faceModelCheck, retryFaceModel,
    voiceCapture, voiceReadback, pauseVoiceForReadback, micLevel, preview, setPreview,
    cameraBlocked: cameraRequested && media.mode === 'hand',
    cameraStatus: media.status, cameraError: media.error,
    calibration: phase ? { ...calibration, label: phase.label, total: phase.seconds } : null,
    selfReport, setSelfReport,
    mismatch: mismatchUntil > Date.now(),
    startCalibration, stopCalibration: () => setCalibration(null), resetBaseline,
    markMismatch() { setMismatchUntil(Date.now() + 120_000) },
    tray: showTray && eligible ? (reading?.shortLabel || 'Signal low') : '',
    handMode: media.mode === 'hand',
  }
}
