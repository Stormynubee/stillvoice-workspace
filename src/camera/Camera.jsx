import { useEffect, useRef, useState } from 'react'
import {
  Camera as CameraIcon,
  CameraOff,
  Download,
  Eye,
  FlipHorizontal2,
  Focus,
  Hand,
  ScanFace,
} from 'lucide-react'
import { DWELL_TIMES } from './controls.mjs'
import { download } from '../tools/tool-shared.js'
import CameraPreview from './CameraPreview.jsx'
import CameraSourcePicker from './CameraSourcePicker.jsx'

const modes = [
  { id: 'off', label: 'Off', icon: CameraOff },
  { id: 'hand', label: 'Hand', icon: Hand },
  { id: 'face', label: 'Face', icon: ScanFace },
  { id: 'gaze', label: 'Gaze', icon: Eye },
]
const dwellFields = [
  ['workspace', 'Workspace dwell time'],
  ['typing', 'Typing dwell time'],
  ['editing', 'Editing dwell time'],
]

const trackingLabels = {
  off: 'Motion control off',
  loading: 'Loading local tracking',
  seeking: 'Looking for movement',
  active: 'Tracking',
  slow: 'Tracking is too slow',
  error: 'Tracking unavailable',
}

const signalCopy = {
  eyes: 'Both eyes need to be visible before gaze or blink selection can start. Face pointing still works with dwell.',
  iris: 'Gaze needs a clear view of both eyes. Use Face for head pointing, or switch scanning.',
  slow: 'Tracking is too slow for selection. It pauses until the camera keeps up. Switch scanning remains available.',
}

export default function Camera({ media, onPractice, onDwellChange }) {
  const video = useRef(null)
  const [snapshotStatus, setSnapshotStatus] = useState('')
  const visual = media.visual
  const gaze = media.mode === 'gaze'
  const face = gaze || media.mode === 'face'
  const blink = face && visual.confirmation === 'blink'
  useEffect(() => {
    document.documentElement.dataset.blinkReady = visual.readiness?.blink ? '1' : ''
  }, [visual.readiness?.blink])
  const tracked = media.trackingStatus === 'active' && media.trackingSignal === 'ready'
  const allowInput = media.canEnableMotion
  const signal = signalCopy[media.trackingSignal] || ''
  function train(kind) {
    media.setInputEnabled(false)
    visual.start(kind)
  }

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
        <CameraSourcePicker media={media} />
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
          {media.mode === 'monitor' && <p role="status">Affect Check is using this camera for local reflection. Choose Face, Gaze, or Hand to steer the pointer.</p>}
          {signal && <p role="status">{signal}</p>}
          {media.trackingStatus === 'active' && (
            <p>{media.motionPaused ? 'Motion input paused. Resume to select workspace controls.' : media.inputEnabled
              ? blink ? 'Look at a control, then close both eyes briefly and reopen to confirm.'
                : 'Move slightly to begin. Rest over a control to select it.'
              : 'Previewing movement. Enable motion input when ready to select controls.'}</p>
          )}
          {media.mode !== 'off' && <div className="camera-buttons">
            {media.motionPaused && <button className="camera-control" type="button" data-gesture data-gesture-while-paused
              disabled={!allowInput} onClick={() => media.setMotionPaused(false)}>Resume motion input</button>}
            <button className="camera-control" type="button" data-gesture={media.inputEnabled ? '' : undefined} data-gesture-while-paused
              disabled={!media.inputEnabled && !allowInput}
              aria-pressed={media.inputEnabled} onClick={() => media.setInputEnabled(!media.inputEnabled)}>
              {media.inputEnabled ? 'Disable motion input' : 'Enable motion input'}
            </button>
          </div>}
        </div>
        {face && <section className="camera-field camera-visual-controls" aria-label="Eye and gaze controls">
          {gaze && <>
            <span>Gaze alignment</span>
            <p>{visual.readiness.gaze ? 'Calibrated for this camera and display.' : 'Calibrate the camera and display before enabling gaze.'}</p>
            {!blink && !visual.readiness.eyes && <p>Look straight ahead and confirm both eyes are open before gaze selection.</p>}
            <div className="camera-buttons">
              {!blink && !visual.readiness.eyes && <button className="camera-control" type="button" data-gesture
                disabled={!tracked} onClick={() => train('open')}>Confirm open eyes</button>}
              <button className="camera-control" type="button" data-gesture
                disabled={!tracked} onClick={() => train('gaze')}>Calibrate gaze</button>
              {visual.readiness.gaze && <button className="camera-control" type="button" data-gesture
                disabled={!tracked} onClick={() => train('drift')}>Check gaze alignment</button>}
            </div>
          </>}
          <span id="camera-confirmation-label">Selection method</span>
          <div className="camera-buttons" role="group" aria-labelledby="camera-confirmation-label">
            <button className="camera-control" type="button" data-gesture aria-pressed={!blink}
              onClick={() => { visual.setConfirmation('dwell'); media.calibrate() }}>Dwell</button>
            <button className="camera-control" type="button" data-gesture aria-pressed={blink}
              disabled={!visual.readiness.blink}
              onClick={() => { visual.setConfirmation('blink'); media.calibrate() }}>Blink</button>
            <button className="camera-control" type="button" data-gesture
              disabled={!tracked || (gaze && media.trackingSignal === 'iris')} onClick={() => train('blink')}>Calibrate blink</button>
          </div>
          {visual.notice && <p role="status">{visual.notice}</p>}
          <button className="camera-control" type="button" data-gesture onClick={onPractice}>Practice typing</button>
        </section>}
        {media.mode !== 'off' && !blink && (
          <div className="camera-field" role="group" aria-label="Dwell timing">
            {dwellFields.map(([kind, label]) => <div className="camera-field" key={kind}>
              <label htmlFor={'camera-dwell-' + kind}>{label}</label>
              <select id={'camera-dwell-' + kind} value={media.dwellTimings[kind] ?? ''} onChange={event => onDwellChange({
                ...media.dwellTimings, [kind]: event.target.value === '' ? null : Number(event.target.value),
              })}>
                {kind === 'typing' && <option value="">Same as workspace</option>}
                {DWELL_TIMES.map(ms => <option key={ms} value={ms}>{ms / 1000} s</option>)}
              </select>
            </div>)}
          </div>
        )}
        {media.inputEnabled && !gaze && <div className="camera-field">
          <button className="camera-control" type="button" onClick={() => media.setAir(!media.air)} data-gesture aria-pressed={media.air}>
            {media.air ? 'Return to dwell pointer' : 'Try directional gestures'}
          </button>
          <p>{media.air ? 'Center, pause, then hold slightly left, right, up, or down. Escape restores the dwell pointer.' : 'Directional gestures give you four shortcuts without pinching.'}</p>
        </div>}
        {media.mode !== 'off' && !gaze && <label className="camera-field">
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
          {!gaze && <button className="camera-control" type="button" data-gesture disabled={media.trackingStatus !== 'active'} onClick={media.calibrate}>
            <Focus size={16} aria-hidden="true" /> Recenter
          </button>}
          <button className="camera-control" type="button" data-gesture disabled={!media.stream} onClick={saveSnapshot}>
            <Download size={16} aria-hidden="true" /> Save snapshot
          </button>
        </div>
        {snapshotStatus && <p className="camera-field" role="status">{snapshotStatus}</p>}
      </div>
    </section>
  )
}
