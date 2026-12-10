import { useCallback, useEffect, useRef, useState } from 'react'
import {
  classifyTracking,
  createDwellController,
  createMotionArming,
  dwellProfile,
  dwellTime,
  mapMotionPoint,
  ORDINARY_CLOSURE_MS,
  TRACKING_TIMEOUT_MS,
} from './controls.mjs'
import './camera.css'
import { createDirectionalGesture } from './directions.mjs'
import { readFaceInput } from './face-input.mjs'
import { useVisualCalibration } from './useVisualCalibration.js'

const frameInterval = 1000 / 14
const initialStatus = { status: 'off', error: '' }

function faceMode(value) {
  return value === 'face' || value === 'gaze' || value === 'monitor'
}

function stopStream(stream) {
  stream?.getTracks().forEach((track) => track.stop())
}

function cameraMessage(error) {
  switch (error.name) {
    case 'NotAllowedError':
      return 'Camera permission was denied. Check camera access in your browser or Windows settings.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'This camera is unavailable. Connect it or choose another camera.'
    case 'NotReadableError':
      return 'The camera could not start. Close any other app using it and retry.'
    default:
      return error.message || 'The camera could not start.'
  }
}

function trackingPoint(points, face) {
  if (face) return points[1]
  const palm = [points[0], points[5], points[9], points[17]]
  if (palm.some((point) => !point)) return null
  return {
    x: palm.reduce((sum, point) => sum + point.x, 0) / palm.length,
    y: palm.reduce((sum, point) => sum + point.y, 0) / palm.length,
  }
}

function targetAt(position, paused) {
  const x = 1 + position.x * (window.innerWidth - 2)
  const y = 1 + position.y * (window.innerHeight - 2)
  const element = document.elementFromPoint(x, y)?.closest('[data-gesture]')
  const target = element instanceof HTMLElement && !element.matches(':disabled, [aria-disabled="true"]') &&
    (!paused || element.hasAttribute('data-gesture-while-paused')) ? element : null
  return { x, y, target }
}

function displayPoint(point) {
  if (!point || point.x < -.15 || point.x > 1.15 || point.y < -.15 || point.y > 1.15) return null
  return { x: Math.min(1, Math.max(0, point.x)), y: Math.min(1, Math.max(0, point.y)) }
}

async function createDetector(mode) {
  const { FaceLandmarker, FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const models = new URL('models/', document.baseURI)
  const wasm = await FilesetResolver.forVisionTasks(new URL('wasm', models).href)
  const face = faceMode(mode)
  const Landmarker = face ? FaceLandmarker : HandLandmarker
  const modelAssetPath = new URL(face ? 'face_landmarker.task' : 'hand_landmarker.task', models).href
  const detector = await Landmarker.createFromOptions(wasm, {
    baseOptions: { modelAssetPath },
    runningMode: 'VIDEO',
    ...(face ? { numFaces: 1, outputFaceBlendshapes: true } : { numHands: 1 }),
  })
  const connections = face
    ? FaceLandmarker.FACE_LANDMARKS_TESSELATION
    : HandLandmarker.HAND_CONNECTIONS
  return { detector, connections }
}

export function useCamera(viewContext, savedDwell, savedSourceId = '', onSourceIdChange = () => {}) {
  const visual = useVisualCalibration()
  const { accept: acceptVisual, invalidate: invalidateVisual, resetGesture } = visual
  const [enabled, updateEnabled] = useState(false)
  const [mode, updateMode] = useState('off')
  const [inputEnabled, updateInputEnabled] = useState(false)
  const [motionPaused, updateMotionPaused] = useState(false)
  const [air, updateAir] = useState(false)
  const [scanSwitch, updateScanSwitch] = useState('')
  const [gain, setGain] = useState(1)
  const [mirror, updateMirror] = useState(true)
  const [overlay, setOverlay] = useState(true)
  const [sourceId, updateSourceId] = useState(savedSourceId)
  const [devices, setDevices] = useState([])
  const [stream, setStream] = useState(null)
  const [cameraState, setCameraState] = useState(initialStatus)
  const [trackingStatus, setTrackingStatus] = useState('off')
  const [trackingSignal, setTrackingSignal] = useState('ready')
  const [trackingError, setTrackingError] = useState('')
  const [requestVersion, retry] = useState(0)
  const desired = useRef({ enabled: false, mode: 'off', sourceId: savedSourceId, requestVersion: 0 })
  const sourceChange = useRef(onSourceIdChange)
  sourceChange.current = onSourceIdChange
  const streamRef = useRef(null)
  const observerRefs = useRef(new Set())
  const visionRef = useRef(null)
  const visionObservers = useRef(new Set())
  const frameRef = useRef(null)
  const cursorRef = useRef(null)
  const pointRef = useRef(null)
  const centerRef = useRef(null)
  const smoothedRef = useRef(null)
  const dwell = useRef(null)
  const dwellSeen = useRef(0)
  const inputEnabledRef = useRef(false)
  const motionPausedRef = useRef(false)
  const airRef = useRef(false)
  const directions = useRef(null)
  const scanDirection = useRef('')
  const scanGesture = useRef(null)
  const arming = useRef(null)
  const liveTarget = useRef(null)
  const closureRef = useRef(null)
  const visualNow = useRef(visual)
  visualNow.current = visual
  const currentView = useRef(viewContext)
  currentView.current = viewContext
  const pointerView = useRef(viewContext)
  const dwellTimings = dwellProfile(savedDwell)
  const settings = useRef(null)
  settings.current = { mirror, dwellTimings, gain }
  if (!dwell.current) dwell.current = createDwellController(TRACKING_TIMEOUT_MS)
  if (!arming.current) arming.current = createMotionArming()
  if (!directions.current) directions.current = createDirectionalGesture()

  const publish = useCallback((frame) => {
    if (frame === null && frameRef.current === null) return
    frameRef.current = frame
    observerRefs.current.forEach((observer) => observer(frame))
  }, [])

  const subscribe = useCallback((observer) => {
    observerRefs.current.add(observer)
    observer(frameRef.current)
    return () => observerRefs.current.delete(observer)
  }, [])

  const publishVision = useCallback((frame) => {
    visionRef.current = frame
    visionObservers.current.forEach((observer) => observer(frame))
  }, [])

  const subscribeVision = useCallback((observer) => {
    visionObservers.current.add(observer)
    observer(visionRef.current)
    return () => visionObservers.current.delete(observer)
  }, [])

  const clearPointer = useCallback(() => {
    closureRef.current = null
    smoothedRef.current = null
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    scanGesture.current?.reset()
    resetGesture()
    liveTarget.current = null
    if (cursorRef.current) cursorRef.current.hidden = true
  }, [resetGesture])

  const clearTracking = useCallback(() => {
    pointRef.current = null
    clearPointer()
    publish(null)
    publishVision(null)
  }, [clearPointer, publish, publishVision])

  const setInputEnabled = useCallback((next) => {
    inputEnabledRef.current = next
    updateInputEnabled(next)
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    resetGesture()
    liveTarget.current = null
    if (!next) {
      motionPausedRef.current = false
      updateMotionPaused(false)
      airRef.current = false
      updateAir(false)
      scanGesture.current = null
      scanDirection.current = ''
      updateScanSwitch('')
    }
  }, [resetGesture])

  const setMotionPaused = useCallback(next => {
    if (!inputEnabledRef.current || motionPausedRef.current === next) return
    motionPausedRef.current = next
    updateMotionPaused(next)
    clearPointer()
  }, [clearPointer])

  const setAir = useCallback(next => {
    airRef.current = next && inputEnabledRef.current && !scanDirection.current && desired.current.mode !== 'gaze' && desired.current.mode !== 'monitor'
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    updateAir(airRef.current)
  }, [])

  const setScanSwitch = useCallback(direction => {
    const value = inputEnabledRef.current && ['up', 'down', 'left', 'right'].includes(direction) ? direction : ''
    if (value === scanDirection.current) return
    scanDirection.current = value
    scanGesture.current = value ? createDirectionalGesture({ edge: .14, hold: 155, only: value }) : null
    if (value) {
      airRef.current = false
      updateAir(false)
      centerRef.current = pointRef.current
      smoothedRef.current = null
    }
    dwell.current.reset()
    arming.current.reset()
    updateScanSwitch(value)
  }, [])

  const invalidateCamera = useCallback(() => {
    stopStream(streamRef.current)
    streamRef.current = null
    setStream(null)
    centerRef.current = null
    setInputEnabled(false)
    invalidateVisual()
    clearTracking()
  }, [clearTracking, setInputEnabled, invalidateVisual])

  const setEnabled = useCallback((next) => {
    if (desired.current.enabled === next) return
    desired.current.enabled = next
    desired.current.requestVersion += 1
    retry(desired.current.requestVersion)
    if (!next) {
      invalidateCamera()
      setCameraState(initialStatus)
    }
    updateEnabled(next)
  }, [invalidateCamera])

  const setMode = useCallback((next) => {
    if (desired.current.mode === next) return
    desired.current.mode = next
    centerRef.current = null
    setInputEnabled(false)
    invalidateVisual()
    clearTracking()
    updateMode(next)
  }, [clearTracking, setInputEnabled, invalidateVisual])

  const setSourceId = useCallback((next) => {
    if (desired.current.sourceId === next) return
    desired.current.sourceId = next
    invalidateCamera()
    updateSourceId(next)
    sourceChange.current(next)
  }, [invalidateCamera])

  useEffect(() => {
    if (desired.current.sourceId === savedSourceId) return
    desired.current.sourceId = savedSourceId
    invalidateCamera()
    updateSourceId(savedSourceId)
  }, [savedSourceId, invalidateCamera])

  const retryCamera = useCallback(() => {
    desired.current.requestVersion += 1
    invalidateCamera()
    retry(desired.current.requestVersion)
  }, [invalidateCamera])

  const calibrate = useCallback(() => {
    centerRef.current = pointRef.current
    smoothedRef.current = null
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    scanGesture.current?.reset()
    resetGesture()
  }, [resetGesture])

  const setMirror = useCallback((next) => {
    smoothedRef.current = null
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    scanGesture.current?.reset()
    resetGesture()
    updateMirror(next)
  }, [resetGesture])

  const refreshDevices = useCallback(async () => {
    try {
      const found = await navigator.mediaDevices?.enumerateDevices()
      setDevices(found?.filter((device) => device.kind === 'videoinput' && device.deviceId) ?? [])
    } catch {
      setDevices([])
    }
  }, [])

  useEffect(() => {
    const cursor = document.createElement('span')
    cursor.className = 'gesture-cursor'
    cursor.setAttribute('aria-hidden', 'true')
    cursor.hidden = true
    document.body.appendChild(cursor)
    cursorRef.current = cursor
    return () => {
      cursorRef.current = null
      cursor.remove()
    }
  }, [])

  useEffect(() => {
    refreshDevices()
    const devicesApi = navigator.mediaDevices
    devicesApi?.addEventListener('devicechange', refreshDevices)
    return () => devicesApi?.removeEventListener('devicechange', refreshDevices)
  }, [refreshDevices])

  useEffect(() => {
    if (!enabled) {
      setCameraState(initialStatus)
      return
    }

    let cancelled = false
    let acquired = null
    let track = null
    function isCurrent() {
      return !cancelled && desired.current.enabled && desired.current.sourceId === sourceId
        && desired.current.requestVersion === requestVersion
    }

    function handleDisconnect() {
      if (!isCurrent()) return
      invalidateCamera()
      setCameraState({ status: 'unavailable', error: 'Camera disconnected. Reconnect it and retry.' })
      refreshDevices()
    }

    async function start() {
      setCameraState({ status: 'requesting', error: '' })
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('This app context does not have camera access.')
        }
        const video = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
        if (sourceId) video.deviceId = { exact: sourceId }
        acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video })
        if (!isCurrent()) {
          stopStream(acquired)
          return
        }
        track = acquired.getVideoTracks()[0]
        if (!track || track.readyState !== 'live') throw new Error('No video track is available.')
        track.addEventListener('ended', handleDisconnect)
        streamRef.current = acquired
        setStream(acquired)
        setCameraState({ status: 'live', error: '' })
        refreshDevices()
      } catch (error) {
        stopStream(acquired)
        if (isCurrent()) setCameraState({ status: 'unavailable', error: cameraMessage(error) })
      }
    }

    start()
    return () => {
      cancelled = true
      track?.removeEventListener('ended', handleDisconnect)
      stopStream(acquired)
      if (streamRef.current === acquired) streamRef.current = null
    }
  }, [enabled, sourceId, requestVersion, invalidateCamera, refreshDevices])

  useEffect(() => {
    setTrackingError('')
    if (!stream || mode === 'off') {
      setTrackingStatus('off')
      clearTracking()
      return
    }

    let aborted = false
    let animation = 0
    let detector = null
    let connections = []
    let lastFrameAt = -Infinity
    let lastVideoTime = -1
    let lastPointAt = -Infinity
    const face = faceMode(mode)
    const deviceId = stream.getVideoTracks()[0]?.getSettings().deviceId || stream.id
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream

    function isCurrent() {
      return !aborted && desired.current.enabled && desired.current.mode === mode && streamRef.current === stream
    }

    function showPoint(point, now, sample, calibration) {
      if (pointerView.current !== currentView.current) {
        pointerView.current = currentView.current
        clearPointer()
      }
      pointRef.current = point
      centerRef.current ??= point
      const config = settings.current
      if (calibration?.contextChanged && mode === 'gaze') {
        setInputEnabled(false)
        clearPointer()
        return
      }
      if (calibration?.blocked) {
        clearPointer()
        return
      }
      const paused = motionPausedRef.current
      const usesBlink = Boolean(calibration?.blinkSelected && (paused || (!airRef.current && !scanGesture.current)))
      const controller = usesBlink ? calibration.controller : null
      const gazeClosure = mode === 'gaze' && !usesBlink && calibration?.eyesValid && calibration.eyeOpen === false
      if (gazeClosure) {
        if (!smoothedRef.current || (closureRef.current !== null && now - closureRef.current > ORDINARY_CLOSURE_MS)) {
          clearPointer()
          return
        }
        closureRef.current ??= now
        holdSelection(smoothedRef.current, now, sample, calibration, null, paused, config, true)
        return
      }
      closureRef.current = null
      const freeze = Boolean(controller && (calibration.eyeOpen === false || controller.holding()))
      const live = mode === 'gaze'
        ? displayPoint(calibration?.eyeOpen ? calibration.gaze : null)
        : mapMotionPoint(point, centerRef.current, mode, config.mirror, config.gain)
      if ((!live && !freeze) || (freeze && !smoothedRef.current) || (usesBlink && !controller)) {
        clearPointer()
        return
      }
      const previous = smoothedRef.current ?? live
      const position = freeze ? previous : {
        x: previous.x + 0.35 * (live.x - previous.x),
        y: previous.y + 0.35 * (live.y - previous.y),
      }
      smoothedRef.current = position
      if (scanGesture.current && !paused) {
        if (cursorRef.current) cursorRef.current.hidden = true
        if (scanGesture.current.update(position, now)) window.dispatchEvent(new Event('stillvoice:typing-switch'))
        return
      }
      if (airRef.current && !paused) {
        const direction = directions.current.update(position, now)
        if (direction) window.dispatchEvent(new CustomEvent('stillvoice:direction', { detail: direction }))
      }
      holdSelection(position, now, sample, calibration, controller, paused, config, false, live)
    }

    function holdSelection(position, now, sample, calibration, controller, paused, config, dwellPaused, live) {
      const armed = (paused || !airRef.current) && inputEnabledRef.current && arming.current.update(position)
      const located = targetAt(position, paused)
      if (!dwellPaused) {
        const target = armed ? located.target : null
        const label = target?.getAttribute('aria-label') ?? target?.textContent
        const dwellKind = target?.dataset.gestureDwell
        if (liveTarget.current?.element !== target || liveTarget.current?.label !== label || liveTarget.current?.dwellKind !== dwellKind) {
          liveTarget.current = target ? { element: target, label, dwellKind } : null
        }
      }
      const dwellTarget = liveTarget.current
      let selection
      if (controller) {
        const openedAim = calibration?.eyeOpen ? (mode === 'gaze' ? displayPoint(calibration.gaze) : live) : null
        const lookedAway = controller.holding() && calibration?.eyeOpen
          && (!openedAim || targetAt(openedAim, paused).target !== dwellTarget?.element)
        selection = controller.update(sample?.eyes, lookedAway ? null : dwellTarget, now)
      } else {
        selection = dwell.current.update(
          dwellTarget, now, dwellTime(config.dwellTimings, dwellTarget?.dwellKind), { paused: dwellPaused },
        )
      }
      const cursor = cursorRef.current
      if (cursor) {
        cursor.style.left = `${located.x}px`
        cursor.style.top = `${located.y}px`
        cursor.style.setProperty('--gesture-progress', `${360 * selection.progress}deg`)
        cursor.classList.toggle('gesture-cursor-armed', armed && (!paused || Boolean(dwellPaused ? dwellTarget : located.target)))
        cursor.hidden = false
      }
      const target = dwellTarget?.element
      if (!dwellPaused && selection && dwellSeen.current > 0.3 && selection.progress === 0 && !selection.activate) {
        dispatchEvent(new CustomEvent('stillvoice:stuck-event', { detail: { type: 'dwell-cancel', t: now, app: 'camera' } }))
      }
      dwellSeen.current = selection?.progress || 0
      if (!dwellPaused && selection.activate && target?.isConnected && !target.matches(':disabled, [aria-disabled="true"]')
        && isCurrent() && document.hasFocus()) target.click()
    }

    function handleHidden() {
      clearTracking()
      setTrackingStatus('seeking')
      setTrackingSignal('seeking')
    }

    function sample(now) {
      if (!isCurrent()) return
      if (document.hidden || !document.hasFocus()) {
        if (pointRef.current) handleHidden()
      } else if (now - lastFrameAt >= frameInterval && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastFrameAt = now
        lastVideoTime = video.currentTime
        try {
          const started = performance.now()
          const result = detector.detectForVideo(video, now)
          const detectorMs = performance.now() - started
          const points = (face ? result.faceLandmarks : result.landmarks)?.[0]
          const point = points && trackingPoint(points, face)
          const finite = Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y))
          const categories = result.faceBlendshapes?.[0]?.categories ?? null
          if (face) {
            publishVision(finite ? {
              video, points, blendshapes: categories, width: video.videoWidth, height: video.videoHeight,
              timestamp: now, detectorMs,
            } : null)
          }
          const sample = face && finite
            ? readFaceInput(points, categories, video.videoWidth / video.videoHeight)
            : null
          const confirmation = visualNow.current.confirmation
          const decision = classifyTracking({
            latencyMs: performance.now() - now,
            detectorMs,
            hasPoint: finite,
            hasEyes: Boolean(sample?.eyes),
            hasFeatures: Boolean(sample?.features),
            requiresEyes: mode !== 'monitor' && (mode === 'gaze' || confirmation === 'blink'),
            requiresFeatures: mode === 'gaze',
          })
          if (!decision.select) {
            if (decision.preview && finite) {
              lastPointAt = performance.now()
              pointRef.current = point
              publish({ points, connections, mode: face ? 'face' : mode, width: video.videoWidth, height: video.videoHeight })
            } else {
              pointRef.current = null
              publish(null)
            }
            clearPointer()
            setTrackingStatus(decision.status)
            setTrackingSignal(decision.signal)
          } else {
            lastPointAt = now
            publish({ points, connections, mode: face ? 'face' : mode, width: video.videoWidth, height: video.videoHeight })
            setTrackingStatus('active')
            setTrackingSignal('ready')
            if (mode === 'monitor') {
              if (cursorRef.current) cursorRef.current.hidden = true
            } else {
              const calibration = sample ? acceptVisual({
                deviceId, videoWidth: video.videoWidth, videoHeight: video.videoHeight, mirror: settings.current.mirror,
              }, sample, now) : null
              showPoint(point, now, sample, calibration)
            }
          }
        } catch {
          clearTracking()
          setTrackingStatus('error')
          setTrackingError('Tracking stopped. Select a tracking mode again to retry.')
          return
        }
      } else if (pointRef.current && now - lastPointAt > TRACKING_TIMEOUT_MS) {
        handleHidden()
      }
      animation = requestAnimationFrame(sample)
    }

    async function start() {
      setTrackingStatus('loading')
      try {
        const model = await createDetector(mode)
        if (!isCurrent()) {
          model.detector.close()
          return
        }
        detector = model.detector
        connections = model.connections
        await video.play()
        if (!isCurrent()) return
        setTrackingStatus('seeking')
        animation = requestAnimationFrame(sample)
      } catch {
        if (!isCurrent()) return
        setTrackingStatus('error')
        setTrackingError('Could not load local tracking. Check the packaged MediaPipe model and WASM files.')
      }
    }

    start()
    return () => {
      aborted = true
      cancelAnimationFrame(animation)
      video.pause()
      video.srcObject = null
      detector?.close()
      clearTracking()
    }
  }, [stream, mode, acceptVisual, clearPointer, clearTracking, publish, setInputEnabled])

  const eyesReady = visual.confirmation === 'blink' ? visual.readiness.blink : visual.readiness.eyes || visual.readiness.blink
  const canEnableMotion = mode !== 'monitor' && trackingStatus === 'active' && trackingSignal === 'ready'
    && (mode !== 'gaze' || (visual.readiness.gaze && eyesReady))
    && (!(mode === 'face' || mode === 'gaze') || visual.confirmation !== 'blink' || visual.readiness.blink)

  return {
    enabled, setEnabled, mode, setMode, mirror, setMirror, overlay, setOverlay,
    inputEnabled, setInputEnabled, canEnableMotion, motionPaused, setMotionPaused,
    air, setAir,
    scanSwitch, setScanSwitch, gain, setGain,
    sourceId, setSourceId, devices, stream, status: cameraState.status,
    error: cameraState.error, trackingStatus, trackingSignal, trackingError, retryCamera,
    calibrate, dwellTimings, subscribe, subscribeVision,
    visual,
  }
}
