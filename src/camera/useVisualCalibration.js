import { useCallback, useEffect, useRef, useState } from 'react'
import { activeRecovery } from '../core/profile-scope.mjs'
import {
  acceptBlinkCalibration, createBlinkController, eyesOpen, fitOpenBaseline, noteOpenSample, validBlinkProfile,
} from './blink-gesture.mjs'
import {
  fitGaze, GAZE_CHECKS, GAZE_DRIFT_LIMIT, GAZE_TARGETS, gazeCalibrationKey, keepGazeProfile,
  projectGaze, representativeGaze, validGazeProfile,
} from './gaze-calibration.mjs'

const STORE_KEY = 'stillvoice.visual-calibration.v1' + (activeRecovery ? '.recovery.' + activeRecovery.id : '')
const ALL_TARGETS = [...GAZE_TARGETS, ...GAZE_CHECKS]
const CENTER = { x: .5, y: .5 }
const INSTRUCTIONS = {
  open: 'Keep both eyes comfortably open and look straight ahead.',
  gaze: 'Look at each dot and keep your head comfortable as it moves.',
  drift: 'Look at the center dot with your eyes open.',
  natural: 'Look ahead and blink normally.',
  deliberate: 'Gently close both eyes for a short count, then reopen them. Do this twice.',
}

function storedProfiles() {
  try {
    const value = JSON.parse(localStorage.getItem(STORE_KEY))
    return {
      gaze: Object.fromEntries(Object.entries(value?.gaze ?? {}).filter(([, profile]) => validGazeProfile(profile)).slice(-8)),
      blink: Object.fromEntries(Object.entries(value?.blink ?? {}).filter(([, profile]) => validBlinkProfile(profile)).slice(-8)),
    }
  } catch {
    return { gaze: {}, blink: {} }
  }
}

function saveProfile(profiles, group, key, value) {
  const entries = Object.entries(profiles[group]).filter(([id]) => id !== key)
  if (value) entries.push([key, value])
  profiles[group] = Object.fromEntries(entries.slice(-8))
  try { localStorage.setItem(STORE_KEY, JSON.stringify(profiles)) } catch { /* Keep the active calibration in memory. */ }
}

function cameraContext({ deviceId, videoWidth, videoHeight, mirror }) {
  return gazeCalibrationKey({
    deviceId, videoWidth, videoHeight, mirror,
    width: window.innerWidth, height: window.innerHeight,
    screenX: window.screenX, screenY: window.screenY,
    screenWidth: window.screen.width, screenHeight: window.screen.height, scale: window.devicePixelRatio,
  })
}

function stepView(session) {
  const point = session.step === 'gaze' ? ALL_TARGETS[session.index]
    : session.step === 'drift' || session.step === 'open' ? CENTER : null
  const detail = session.step === 'gaze' ? ` Dot ${session.index + 1} of ${ALL_TARGETS.length}.`
    : session.step === 'natural' ? ' Step 1 of 2.'
    : session.step === 'deliberate' ? ' Step 2 of 2.'
    : session.step === 'open' ? ' Eyes open.'
    : ''
  return {
    point, kind: session.kind, index: session.index, step: session.step,
    total: session.step === 'gaze' ? ALL_TARGETS.length : null,
    instruction: INSTRUCTIONS[session.step], detail,
  }
}

export function useVisualCalibration() {
  const profiles = useRef(null)
  profiles.current ??= storedProfiles()
  const scope = useRef(null)
  const session = useRef(null)
  const blink = useRef({ profile: null, controller: null })
  const confirmation = useRef('dwell')
  const openBaseline = useRef(null)
  const [readiness, setReadiness] = useState({ gaze: false, blink: false, eyes: false })
  const [view, setView] = useState(null)
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState('dwell')
  const resetGesture = useCallback(() => blink.current.controller?.reset(), [])

  const finish = useCallback(message => {
    session.current = null
    setView(null)
    resetGesture()
    setNotice(message)
  }, [resetGesture])

  const thresholdsFor = useCallback(deviceId => {
    const blinkProfile = deviceId && Object.hasOwn(profiles.current.blink, deviceId) ? profiles.current.blink[deviceId] : null
    if (validBlinkProfile(blinkProfile)) return blinkProfile
    return openBaseline.current?.deviceId === deviceId ? openBaseline.current : null
  }, [])

  const refresh = useCallback(current => {
    setReadiness({
      gaze: Boolean(current && Object.hasOwn(profiles.current.gaze, current.key)),
      blink: Boolean(current && Object.hasOwn(profiles.current.blink, current.deviceId)),
      eyes: Boolean(thresholdsFor(current?.deviceId)),
    })
  }, [thresholdsFor])

  const invalidate = useCallback(() => {
    scope.current = null
    if (session.current) finish('Camera calibration was interrupted.')
    resetGesture()
    refresh(null)
  }, [finish, refresh, resetGesture])

  const cancel = useCallback(() => {
    if (session.current) finish('Camera calibration cancelled.')
  }, [finish])

  const start = useCallback(kind => {
    if (!scope.current || session.current) return
    const needsOpen = kind !== 'blink' && !thresholdsFor(scope.current.deviceId)
    const next = {
      kind, key: scope.current.key, deviceId: scope.current.deviceId,
      index: 0, step: kind === 'blink' ? 'natural' : needsOpen ? 'open' : kind,
      since: null, frames: [], openFrames: [], measurements: [], natural: [],
    }
    session.current = next
    resetGesture()
    setNotice('')
    setView(stepView(next))
  }, [resetGesture, thresholdsFor])

  const setConfirmation = useCallback(next => {
    if (next === 'blink' && !Object.hasOwn(profiles.current.blink, scope.current?.deviceId)) return
    confirmation.current = next
    setSelected(next)
    resetGesture()
  }, [resetGesture])

  useEffect(() => {
    if (!view) return
    const timeout = setTimeout(() => finish(view.kind === 'blink'
      ? 'StillVoice could not separate the held blinks from ordinary blinking. Try again or choose dwell.'
      : view.step === 'open'
        ? 'StillVoice could not get a steady view of both open eyes. Try again.'
        : 'StillVoice could not get a steady gaze sample. Try again, or use Face or switch input.'), view.kind === 'blink' ? 12_000 : 6500)
    return () => clearTimeout(timeout)
  }, [view, finish])

  const accept = useCallback((context, sample, time) => {
    const current = { ...context, key: cameraContext(context) }
    const contextChanged = Boolean(scope.current && scope.current.key !== current.key)
    if (scope.current?.key !== current.key) {
      scope.current = current
      resetGesture()
      refresh(current)
    }
    const training = session.current
    const gazeProfile = profiles.current.gaze[current.key]
    const blinkProfile = Object.hasOwn(profiles.current.blink, current.deviceId) ? profiles.current.blink[current.deviceId] : null
    const eyeProfile = validBlinkProfile(blinkProfile) ? blinkProfile : thresholdsFor(current.deviceId)
    if (!training) {
      if (blink.current.profile !== blinkProfile) {
        blink.current = { profile: blinkProfile, controller: blinkProfile ? createBlinkController(blinkProfile) : null }
      }
      return {
        gaze: projectGaze(gazeProfile, sample.features),
        eyeOpen: eyesOpen(sample.eyes, eyeProfile),
        eyesValid: Boolean(sample.eyes),
        blinkSelected: confirmation.current === 'blink',
        controller: confirmation.current === 'blink' ? blink.current.controller : null,
        contextChanged,
      }
    }
    const blocked = { blocked: true }
    if (training.key !== current.key) {
      finish('The camera or display changed. Start calibration again.')
      return blocked
    }
    training.since ??= time
    if (training.step === 'open') {
      training.openFrames = noteOpenSample(training.openFrames, sample.eyes, time)
      const baseline = fitOpenBaseline(training.openFrames)
      if (!baseline) return blocked
      openBaseline.current = { deviceId: current.deviceId, open: baseline.open }
      refresh(current)
      if (training.kind === 'open') {
        finish('Open eyes confirmed for this camera.')
        return blocked
      }
      training.step = training.kind === 'drift' ? 'drift' : 'gaze'
      training.since = null
      training.frames = []
      training.openFrames = []
      setView(stepView(training))
      return blocked
    }
    if (training.kind === 'blink') {
      if (!sample.eyes) return blocked
      training.frames.push({ ...sample.eyes, time })
      if (training.step === 'natural' && time - training.since >= 3200) {
        training.natural = training.frames
        training.frames = []
        training.since = time
        training.step = 'deliberate'
        setView(stepView(training))
      } else if (training.step === 'deliberate' && training.frames.length >= 12) {
        const profile = acceptBlinkCalibration(training.natural, training.frames)
        if (profile) {
          saveProfile(profiles.current, 'blink', current.deviceId, profile)
          openBaseline.current = null
          refresh(current)
          finish('Blink calibration passed. Select Blink to confirm by closing both eyes briefly and reopening.')
        }
      }
      return blocked
    }
    if (!sample.features || !eyesOpen(sample.eyes, eyeProfile) || time - training.since < 630) return blocked
    training.frames.push(sample.features)
    if (training.frames.length > 8) training.frames.shift()
    if (training.frames.length < 8) return blocked
    const measured = representativeGaze(training.frames)
    if (!measured) return blocked
    if (training.kind === 'drift') {
      const estimate = projectGaze(gazeProfile, measured)
      if (!estimate || Math.hypot(estimate.x - CENTER.x, estimate.y - CENTER.y) > GAZE_DRIFT_LIMIT) {
        saveProfile(profiles.current, 'gaze', current.key, null)
        refresh(current)
        finish('Gaze drifted from the center. Calibrate again or use Face or switch input.')
      } else {
        finish('Gaze center check passed.')
      }
      return blocked
    }
    training.measurements.push({ point: ALL_TARGETS[training.index], frames: training.frames })
    training.index += 1
    training.frames = []
    training.since = null
    if (training.index < ALL_TARGETS.length) {
      setView(stepView(training))
      return blocked
    }
    const previous = profiles.current.gaze[current.key]
    const model = fitGaze(training.measurements.slice(0, GAZE_TARGETS.length), training.measurements.slice(GAZE_TARGETS.length))
    const kept = keepGazeProfile(previous, model)
    if (validGazeProfile(model)) saveProfile(profiles.current, 'gaze', current.key, model)
    refresh(current)
    finish(validGazeProfile(model)
      ? 'Gaze passed the alignment checks. Enable motion input to use it.'
      : kept
        ? 'Gaze did not pass the independent alignment checks. The last passing alignment is still available.'
        : 'Gaze did not pass the independent alignment checks. Try again, or use Face or switch input.')
    return blocked
  }, [finish, refresh, resetGesture, thresholdsFor])

  return {
    accept, invalidate, resetGesture, start, cancel, view, notice, readiness, confirmation: selected, setConfirmation,
  }
}
