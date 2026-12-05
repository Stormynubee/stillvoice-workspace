import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createDwellController,
  createMotionArming,
  DEFAULT_DWELL_MS,
  mapMotionPoint,
  TRACKING_TIMEOUT_MS,
} from './controls.mjs'
import './camera.css'
import { createDirectionalGesture } from './directions.mjs'

const frameInterval = 1000 / 14
const initialStatus = { status: 'off', error: '' }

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

function trackingPoint(points, mode) {
  if (mode === 'face') return points[1]
  const palm = [points[0], points[5], points[9], points[17]]
  if (palm.some((point) => !point)) return null
  return {
    x: palm.reduce((sum, point) => sum + point.x, 0) / palm.length,
    y: palm.reduce((sum, point) => sum + point.y, 0) / palm.length,
  }
}

async function createDetector(mode) {
  const { FaceLandmarker, FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const models = new URL('models/', document.baseURI)
  const wasm = await FilesetResolver.forVisionTasks(new URL('wasm', models).href)
  const face = mode === 'face'
  const Landmarker = face ? FaceLandmarker : HandLandmarker
  const modelAssetPath = new URL(face ? 'face_landmarker.task' : 'hand_landmarker.task', models).href
  const detector = await Landmarker.createFromOptions(wasm, {
    baseOptions: { modelAssetPath },
    runningMode: 'VIDEO',
    ...(face ? { numFaces: 1 } : { numHands: 1 }),
  })
  const connections = face
    ? FaceLandmarker.FACE_LANDMARKS_TESSELATION
    : HandLandmarker.HAND_CONNECTIONS
  return { detector, connections }
}

export function useCamera() {
  const [enabled, updateEnabled] = useState(false)
  const [mode, updateMode] = useState('off')
  const [inputEnabled, updateInputEnabled] = useState(false)
  const [air, updateAir] = useState(false)
  const [scanSwitch, updateScanSwitch] = useState('')
  const [gain, setGain] = useState(1)
  const [mirror, updateMirror] = useState(true)
  const [overlay, setOverlay] = useState(true)
  const [sourceId, updateSourceId] = useState('')
  const [devices, setDevices] = useState([])
  const [stream, setStream] = useState(null)
  const [cameraState, setCameraState] = useState(initialStatus)
  const [trackingStatus, setTrackingStatus] = useState('off')
  const [trackingError, setTrackingError] = useState('')
  const [dwellMs, setDwellMs] = useState(DEFAULT_DWELL_MS)
  const [requestVersion, retry] = useState(0)
  const desired = useRef({ enabled: false, mode: 'off', sourceId: '', requestVersion: 0 })
  const streamRef = useRef(null)
  const observerRefs = useRef(new Set())
  const frameRef = useRef(null)
  const cursorRef = useRef(null)
  const pointRef = useRef(null)
  const centerRef = useRef(null)
  const smoothedRef = useRef(null)
  const dwell = useRef(null)
  const inputEnabledRef = useRef(false)
  const airRef = useRef(false)
  const directions = useRef(null)
  const scanDirection = useRef('')
  const scanGesture = useRef(null)
  const arming = useRef(null)
  const settings = useRef({ mirror, dwellMs, gain })
  settings.current = { mirror, dwellMs, gain }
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

  const clearTracking = useCallback(() => {
    pointRef.current = null
    smoothedRef.current = null
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    scanGesture.current?.reset()
    if (cursorRef.current) cursorRef.current.hidden = true
    publish(null)
  }, [publish])

  const setInputEnabled = useCallback((next) => {
    inputEnabledRef.current = next
    updateInputEnabled(next)
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    if (!next) {
      airRef.current = false
      updateAir(false)
      scanGesture.current = null
      scanDirection.current = ''
      updateScanSwitch('')
    }
  }, [])

  const setAir = useCallback(next => {
    airRef.current = next && inputEnabledRef.current && !scanDirection.current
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
    clearTracking()
  }, [clearTracking, setInputEnabled])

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
    clearTracking()
    updateMode(next)
  }, [clearTracking, setInputEnabled])

  const setSourceId = useCallback((next) => {
    if (desired.current.sourceId === next) return
    desired.current.sourceId = next
    invalidateCamera()
    updateSourceId(next)
  }, [invalidateCamera])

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
  }, [])

  const setMirror = useCallback((next) => {
    smoothedRef.current = null
    dwell.current.reset()
    arming.current.reset()
    directions.current.reset()
    scanGesture.current?.reset()
    updateMirror(next)
  }, [])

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
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream

    function isCurrent() {
      return !aborted && desired.current.enabled && desired.current.mode === mode && streamRef.current === stream
    }

    function showPoint(point, now) {
      pointRef.current = point
      centerRef.current ??= point
      const config = settings.current
      const next = mapMotionPoint(point, centerRef.current, mode, config.mirror, config.gain)
      const previous = smoothedRef.current ?? next
      const position = {
        x: previous.x + 0.35 * (next.x - previous.x),
        y: previous.y + 0.35 * (next.y - previous.y),
      }
      smoothedRef.current = position
      if (scanGesture.current) {
        if (cursorRef.current) cursorRef.current.hidden = true
        if (scanGesture.current.update(position, now)) window.dispatchEvent(new Event('stillvoice:typing-switch'))
        return
      }
      if (airRef.current) {
        const direction = directions.current.update(position, now)
        if (direction) window.dispatchEvent(new CustomEvent('stillvoice:direction', { detail: direction }))
      }
      const armed = !airRef.current && inputEnabledRef.current && arming.current.update(position)
      const x = 1 + position.x * (window.innerWidth - 2)
      const y = 1 + position.y * (window.innerHeight - 2)
      const element = document.elementFromPoint(x, y)?.closest('[data-gesture]')
      const target = armed && element instanceof HTMLElement
        && !element.matches(':disabled, [aria-disabled="true"]') ? element : null
      const { progress, activate } = dwell.current.update(target, now, config.dwellMs)
      const cursor = cursorRef.current
      if (cursor) {
        cursor.style.left = `${x}px`
        cursor.style.top = `${y}px`
        cursor.style.setProperty('--gesture-progress', `${360 * progress}deg`)
        cursor.classList.toggle('gesture-cursor-armed', armed)
        cursor.hidden = false
      }
      if (activate && target?.isConnected && isCurrent()) target.click()
    }

    function handleHidden() {
      clearTracking()
      setTrackingStatus('seeking')
    }

    function sample(now) {
      if (!isCurrent()) return
      if (document.hidden || !document.hasFocus()) {
        if (pointRef.current) handleHidden()
      } else if (now - lastFrameAt >= frameInterval && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastFrameAt = now
        lastVideoTime = video.currentTime
        try {
          const result = detector.detectForVideo(video, now)
          const points = (mode === 'face' ? result.faceLandmarks : result.landmarks)?.[0]
          const point = points && trackingPoint(points, mode)
          const fresh = performance.now() - now <= TRACKING_TIMEOUT_MS
          if (fresh && point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
            lastPointAt = now
            publish({ points, connections, mode, width: video.videoWidth, height: video.videoHeight })
            setTrackingStatus('active')
            showPoint(point, now)
          } else {
            handleHidden()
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
  }, [stream, mode, clearTracking, publish])

  return {
    enabled, setEnabled, mode, setMode, mirror, setMirror, overlay, setOverlay,
    inputEnabled, setInputEnabled,
    air, setAir,
    scanSwitch, setScanSwitch, gain, setGain,
    sourceId, setSourceId, devices, stream, status: cameraState.status,
    error: cameraState.error, trackingStatus, trackingError, retryCamera,
    calibrate, dwellMs, setDwellMs, subscribe,
  }
}
