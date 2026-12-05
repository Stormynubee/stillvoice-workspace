import { useEffect, useRef, useState } from 'react'
import {
  Camera as CameraIcon,
  CameraOff,
  Download,
  FlipHorizontal2,
  Focus,
  Hand,
  ScanFace,
} from 'lucide-react'
import { previewRect } from './controls.mjs'
import { download } from '../tools/tool-shared.js'

const modes = [
  { id: 'off', label: 'Off', icon: CameraOff },
  { id: 'hand', label: 'Hand', icon: Hand },
  { id: 'face', label: 'Face', icon: ScanFace },
]

const cameraLabels = {
  off: 'Camera off',
  requesting: 'Starting camera',
  live: 'Camera on',
  unavailable: 'Camera unavailable',
}

const trackingLabels = {
  off: 'Motion control off',
  loading: 'Loading local tracking',
  seeking: 'Looking for movement',
  active: 'Tracking',
  error: 'Tracking unavailable',
}

function drawLandmarks(canvas, frame, video, mirror) {
  const bounds = canvas.getBoundingClientRect()
  const density = window.devicePixelRatio || 1
  const width = Math.round(bounds.width * density)
  const height = Math.round(bounds.height * density)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, width, height)
  if (!frame) return

  const rect = previewRect(bounds.width, bounds.height, video.videoWidth, video.videoHeight)
  if (!rect) return
  const pointX = (point) => rect.x + (mirror ? 1 - point.x : point.x) * rect.width
  const pointY = (point) => rect.y + point.y * rect.height
  context.setTransform(density, 0, 0, density, 0, 0)
  context.beginPath()
  for (const connection of frame.connections ?? []) {
    const from = frame.points[connection.start]
    const to = frame.points[connection.end]
    if (!from || !to) continue
    context.moveTo(pointX(from), pointY(from))
    context.lineTo(pointX(to), pointY(to))
  }
  context.strokeStyle = frame.mode === 'face' ? 'rgba(193, 239, 205, 0.65)' : '#c1efcd'
  context.lineWidth = frame.mode === 'face' ? 0.7 : 2
  context.stroke()
  if (frame.mode === 'hand') {
    context.fillStyle = '#fffefe'
    for (const point of frame.points) {
      context.beginPath()
      context.arc(pointX(point), pointY(point), 2, 0, Math.PI * 2)
      context.fill()
    }
  }
}

function CameraPreview({ media, video }) {
  const canvas = useRef(null)
  const { stream, mirror, overlay, subscribe } = media

  useEffect(() => {
    const element = video.current
    element.srcObject = stream
    if (stream) element.play().catch(() => {})
    return () => { element.srcObject = null }
  }, [stream])

  useEffect(() => {
    const surface = canvas.current
    const element = video.current
    let lastFrame = null
    const redraw = () => drawLandmarks(surface, overlay && stream ? lastFrame : null, element, mirror)
    const resize = new ResizeObserver(redraw)
    resize.observe(surface)
    element.addEventListener('resize', redraw)
    const unsubscribe = subscribe((frame) => {
      lastFrame = frame
      redraw()
    })
    return () => {
      unsubscribe()
      resize.disconnect()
      element.removeEventListener('resize', redraw)
    }
  }, [stream, mirror, overlay, subscribe])

  return (
    <div className="camera-preview">
      <video
        ref={video}
        className={mirror ? 'camera-mirror' : ''}
        aria-label="Local camera preview"
        autoPlay
        muted
        playsInline
      />
      <canvas ref={canvas} aria-hidden="true" />
      {!stream && (
        <div className="camera-empty">
          <CameraIcon size={32} strokeWidth={1.25} aria-hidden="true" />
          <p>{media.status === 'requesting' ? 'Waiting for camera access' : 'Camera preview is off'}</p>
        </div>
      )}
      <span className="camera-preview-status">
        <span className={stream ? 'camera-status-dot camera-status-live' : 'camera-status-dot'} />
        {cameraLabels[media.status]}
      </span>
    </div>
  )
}

export default function Camera({ media }) {
  const video = useRef(null)
  const [snapshotStatus, setSnapshotStatus] = useState('')

  function saveSnapshot() {
    const source = video.current
    if (!source?.videoWidth || !source.videoHeight) {
      setSnapshotStatus('Wait for the preview to start.')
      return
    }
    const frame = document.createElement('canvas')
    frame.width = source.videoWidth
    frame.height = source.videoHeight
    const context = frame.getContext('2d')
    if (!context) return
    if (media.mirror) context.setTransform(-1, 0, 0, 1, frame.width, 0)
    context.drawImage(source, 0, 0)
    frame.toBlob((image) => {
      if (!image) {
        setSnapshotStatus('The snapshot could not be saved.')
        return
      }
      download(image, `StillVoice-Camera-${Date.now()}.png`)
      setSnapshotStatus('Snapshot sent to downloads.')
    }, 'image/png')
  }

  return (
    <section className="workspace-camera" aria-label="Camera settings">
      <CameraPreview media={media} video={video} />
      <div className="camera-settings">
        <div className="camera-setting-row">
          <div>
            <h2>Local camera</h2>
            <p>Use a built-in or USB camera for motion controls.</p>
          </div>
          <button
            className="camera-control camera-primary"
            type="button"
            data-gesture
            aria-pressed={media.enabled}
            onClick={() => media.setEnabled(!media.enabled)}
          >
            {media.enabled ? <CameraOff size={16} aria-hidden="true" /> : <CameraIcon size={16} aria-hidden="true" />}
            {media.enabled ? 'Turn camera off' : 'Turn camera on'}
          </button>
        </div>
        {(media.error || media.trackingError) && (
          <div className="camera-error" role="status">
            <span>{media.error || media.trackingError}</span>
            {media.error && (
              <button type="button" data-gesture className="camera-control" onClick={media.retryCamera}>Retry camera</button>
            )}
          </div>
        )}
        <label className="camera-field">
          Camera source
          <select value={media.sourceId} onChange={(event) => media.setSourceId(event.target.value)}>
            <option value="">Default camera</option>
            {media.sourceId && !media.devices.some((device) => device.deviceId === media.sourceId) && (
              <option value={media.sourceId}>Disconnected camera</option>
            )}
            {media.devices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `Camera ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
        <div className="camera-field">
          <span id="camera-motion-label">Motion control</span>
          <div className="camera-buttons" role="group" aria-labelledby="camera-motion-label">
            {modes.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className="camera-control"
                type="button"
                data-gesture
                aria-pressed={media.mode === id}
                onClick={() => media.setMode(id)}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <p role="status">{trackingLabels[media.trackingStatus]}</p>
          {media.trackingStatus === 'active' && (
            <p>{media.inputEnabled ? 'Move slightly to begin. Rest over a control to select it.' : 'Previewing movement. Enable motion input when ready to select controls.'}</p>
          )}
          {media.mode !== 'off' && <div className="camera-buttons">
            <button className="camera-control" type="button" data-gesture={media.inputEnabled ? '' : undefined}
              disabled={!media.inputEnabled && media.trackingStatus !== 'active'}
              aria-pressed={media.inputEnabled} onClick={() => media.setInputEnabled(!media.inputEnabled)}>
              {media.inputEnabled ? 'Disable motion input' : 'Enable motion input'}
            </button>
          </div>}
        </div>
        {media.mode !== 'off' && (
          <label className="camera-field">
            Dwell time
            <select value={media.dwellMs} onChange={(event) => media.setDwellMs(Number(event.target.value))}>
              <option value={500}>0.5 seconds</option>
              <option value={700}>0.7 seconds</option>
              <option value={1000}>1 second</option>
              <option value={1400}>1.4 seconds</option>
            </select>
          </label>
        )}
        {media.inputEnabled && <div className="camera-field">
          <button className="camera-control" type="button" onClick={() => media.setAir(!media.air)} data-gesture aria-pressed={media.air}>
            {media.air ? 'Return to dwell pointer' : 'Try directional gestures'}
          </button>
          <p>{media.air ? 'Center, pause, then hold slightly left, right, up, or down. Escape restores the dwell pointer.' : 'Directional gestures give you four shortcuts without pinching.'}</p>
        </div>}
        {media.mode !== 'off' && <label className="camera-field">
          Pointer sensitivity
          <input type="range" min=".7" max="2.2" step=".1" value={media.gain} onChange={e => media.setGain(Number(e.currentTarget.value))}/>
          <span>{Math.round(media.gain * 100)}%</span>
        </label>}
        <div className="camera-setting-actions">
          <button className="camera-control" type="button" data-gesture aria-pressed={media.mirror} onClick={() => media.setMirror(!media.mirror)}>
            <FlipHorizontal2 size={16} aria-hidden="true" /> Mirror
          </button>
          <button className="camera-control" type="button" data-gesture aria-pressed={media.overlay} onClick={() => media.setOverlay(!media.overlay)}>
            <ScanFace size={16} aria-hidden="true" /> Show mesh
          </button>
          <button className="camera-control" type="button" data-gesture disabled={media.trackingStatus !== 'active'} onClick={media.calibrate}>
            <Focus size={16} aria-hidden="true" /> Recenter
          </button>
          <button className="camera-control" type="button" data-gesture disabled={!media.stream} onClick={saveSnapshot}>
            <Download size={16} aria-hidden="true" /> Save snapshot
          </button>
        </div>
        {snapshotStatus && <p className="camera-field" role="status">{snapshotStatus}</p>}
      </div>
    </section>
  )
}
