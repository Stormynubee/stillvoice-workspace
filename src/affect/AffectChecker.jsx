import { useId, useRef, useState } from 'react'
import { ChevronDown, ScanFace, Waves } from 'lucide-react'
import CameraPreview from '../camera/CameraPreview.jsx'
import CameraSourcePicker from '../camera/CameraSourcePicker.jsx'
import MicrophonePicker from '../voice/MicrophonePicker.jsx'
import ReaderSpeech from '../tools/ReaderSpeech.jsx'
import { pitchDelivery } from './combined-cue.mjs'
import './affect.css'

const sensorCopy = {
  face: ['Face and eyes', 'Face and eye cues from the workspace camera.'],
  rppg: ['Contactless pulse', 'A pulse estimate from tiny color changes in the face. Heart-rate variability waits for 30 steady seconds.'],
  voice: ['Voice tone', 'Pitch and tone cues from short clips. Words are not kept.'],
  typing: ['Typing rhythm', 'Timings only. Typed characters are never read or stored.'],
}

function meter(value, min, max) {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, (value - min) / (max - min) * 100))
}

const labelOf = label => label[0].toUpperCase() + label.slice(1)

function Meter({ label, percent }) {
  const ready = Number.isFinite(percent)
  return <div className="affect-meter" role={ready ? 'meter' : 'progressbar'} aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={ready ? percent : undefined}>
    {ready && <span style={{ width: percent + '%' }}/>}
  </div>
}

function SensorToggle({ id, on, change, t }) {
  const [title] = sensorCopy[id]
  return <button type="button" className="button affect-sensor-toggle" data-gesture aria-pressed={on}
    aria-label={`${t(title)} ${t(on ? 'On' : 'Off')}`} onClick={() => change(!on)}>
    <span>{t(title)}</span><strong>{t(on ? 'On' : 'Off')}</strong>
  </button>
}

const sensorToggleKey = { face: 'cameraVision', voice: 'voiceTone', rppg: 'cameraRppg', typing: 'typingRhythm' }
const pausedCopy = 'Return to this window or exit Focus Lock to resume sensing.'
const captureLabel = { live: 'Live', requesting: 'Starting', starting: 'Starting', busy: 'Busy', unavailable: 'Unavailable', paused: 'Paused' }

function describeFace(affect, face) {
  if (!affect.toggles.cameraVision) return ['Off', 'Turn on Face and eyes to see expression levels.']
  if (affect.paused) return ['Paused', pausedCopy]
  if (affect.cameraBlocked) return ['Camera busy', 'Hand control is using the camera. Pause it in Camera to use face and pulse here.']
  if (affect.cameraStatus === 'unavailable') return ['Unavailable', 'Check camera access or choose another camera.']
  if (!affect.desktopModelsAvailable) return ['Desktop app required', 'Open Still Voice desktop app to run local expression scores.']
  if (affect.faceModelCheck === 'checking') return ['Checking expression model', 'Checking the local model on this device.']
  if (affect.faceModelCheck === 'missing') return ['Model files missing', 'Install the local expression model to see expression scores.']
  if (affect.faceModelCheck === 'failed') return ['Model could not start', 'Retry the local model check.']
  if (affect.packs?.fer === false) return ['Model unavailable', 'Facial-expression scores need the local expression model.']
  if (Number.isFinite(face?.sqi) && face.sqi < 0.5) return ['Weak signal', face.detail || 'Face the camera and hold still in even light.']
  if (face?.expressionScores?.length) return face.expression
    ? [labelOf(face.expression), 'Leading facial-expression match.']
    : ['No clear expression', 'No single expression stands out yet.']
  return ['Waiting for a clear face signal', 'Face the camera and hold still in even light.']
}

function describeVoice(affect, voice) {
  if (!affect.toggles.voiceTone) return ['Off', 'Turn on Voice tone to sample your microphone.']
  if (affect.paused) return ['Paused', pausedCopy]
  if (affect.voiceReadback) return ['Paused', 'The microphone is paused for readback.']
  if (affect.voiceCapture === 'busy' || affect.voiceCapture === 'unavailable') {
    return [affect.voiceCapture === 'busy' ? 'Busy' : 'Unavailable', affect.voiceBlocked]
  }
  if (!affect.desktopModelsAvailable) return ['Desktop app required', 'You can still see the microphone level.']
  if (affect.packs?.voice === false) return ['Model unavailable', 'You can still see the microphone level.']
  if (voice?.emotion) return [labelOf(voice.emotion), 'Voice tone match, without a model score.']
  if (voice?.awaiting) return ['Checking speech', '']
  if (voice?.hasSpeech) return ['No clear voice tone', voice.candidate
    ? 'One tone cue detected. A second phrase can confirm it.'
    : 'Speech detected, but the voice model is unsure. Try a full sentence, then pause.']
  return ['Waiting for speech', 'Say a short phrase in your usual voice, then pause.']
}

const deliveryCopy = {
  varied: 'Pitch varied across the phrase.',
  steady: 'Pitch stayed mostly steady across the phrase.',
}

function combinedDescription(cue, t) {
  const label = value => t(labelOf(value))
  const pair = () => `${t('Facial expression')}: ${label(cue.face)}. ${t('Voice tone')}: ${label(cue.voice)}.`
  if (cue?.kind === 'agreement') return [`${t('Face and voice agree')}: ${label(cue.label)}`, t('Both models picked up a similar cue during the same phrase.')]
  if (cue?.kind === 'voice-assisted') return [`${t('Voice helped clarify the face cue')}: ${label(cue.label)}`,
    t('Two voice samples matched one of the two close facial expressions.')]
  if (cue?.kind === 'mixed') return [t('Face and voice differ'), pair()]
  if (cue?.kind === 'separate') return [t('Cues from different moments'), pair()]
  if (cue?.kind === 'face') return [`${t('Face cue only')}: ${label(cue.label)}`,
    t(cue.speech ? 'Speech was detected, but the voice tone was unclear.' : 'No recent voice cue to compare.'),
    cue.delivery ? t(deliveryCopy[cue.delivery]) : '']
  if (cue?.kind === 'voice') return [`${t('Voice cue only')}: ${label(cue.label)}`, t('No clear face cue to compare.')]
  if (cue?.kind === 'speech') return [t('Speech detected'), t('No clear face or voice cue yet.')]
  return null
}

export default function AffectChecker({ affect, media, microphoneId, microphoneLease, onMicrophoneChange,
  openApp, quiet, onQuiet, language, otherAudioInput, beforeResultRead, t }) {
  const video = useRef(null)
  const spokenResult = useRef(null)
  const detailsId = useId()
  const [showDetails, setShowDetails] = useState(false)
  const reading = affect.reading
  const channels = affect.channels ?? {}
  const phase = affect.calibration
  const pack = affect.packs
  const face = affect.toggles.cameraVision && !affect.paused ? channels.face : null
  const voice = affect.toggles.voiceTone && !affect.paused ? channels.voice : null
  const delivery = pitchDelivery(voice?.pitchSpan)
  const combined = !affect.paused && !affect.voiceReadback ? channels.combined : null
  const result = affect.paused ? null : affect.voiceReadback ? spokenResult.current : combinedDescription(combined, t)
  const readbackText = result && !affect.voiceReadback ? [`${result[0]}.`, ...result.slice(1)].filter(Boolean).join(' ') : ''
  const expressionScores = face?.expressionScores ?? []
  const summaries = [
    { id: 'face', icon: ScanFace, status: describeFace(affect, face) },
    { id: 'voice', icon: Waves, status: combined?.kind === 'agreement' && !voice?.emotion
      ? [labelOf(combined.label), 'Matches the face cue from the same phrase.']
      : describeVoice(affect, voice) },
  ]
  const toggle = id => <SensorToggle id={id} on={affect.toggles[sensorToggleKey[id]]} t={t}
    change={value => affect.setToggle(sensorToggleKey[id], value)}/>
  return <div className="app-page affect-page">
    <header className="affect-heading">
      <p className="affect-eyebrow">{t('Optional sensor check-in')}</p>
      <h1>{t('Affect Check')}</h1>
      <p>{t('Take a moment to notice how you feel. Face and voice cues stay on this device. This is not a medical check.')}</p>
    </header>
    <section className="affect-panel affect-live-inputs" aria-label={t('Live inputs')}>
      <div className="affect-section-heading"><div><h2>{t('Live inputs')}</h2>
        <p>{t('Preview your camera or turn on the signals you want to explore.')}</p></div></div>
      <div className="affect-input-layout">
        <div className="affect-camera-column">
          <CameraPreview media={media} video={video} visible={affect.preview} faceOnly mesh={media.overlay}
            className="affect-camera-preview" t={t}/>
          <div className="affect-camera-actions">
            <button type="button" className="button" data-gesture aria-pressed={affect.preview} onClick={() => affect.setPreview(!affect.preview)}>
              {t(affect.preview ? 'Hide preview' : 'Show preview')}
            </button>
            <button type="button" className="button" data-gesture aria-pressed={media.overlay} onClick={() => media.setOverlay(!media.overlay)}>
              {t(media.overlay ? 'Hide face mesh' : 'Show face mesh')}
            </button>
          </div>
          {affect.cameraBlocked && !affect.toggles.cameraVision &&
            <p className="affect-input-status" role="status">{t('Hand control is using the camera. Pause it in Camera to use face and pulse here.')}</p>}
          {affect.cameraError && <div className="affect-input-status" role="status">
            <span>{t(affect.cameraError)}</span>
            {affect.cameraStatus === 'unavailable' && <button type="button" className="button" data-gesture onClick={media.retryCamera}>{t('Retry camera')}</button>}
          </div>}
          <div className="affect-device-state" role="status">
            <span className={media.status === 'live' ? 'camera-status-dot camera-status-live' : 'camera-status-dot'}/>
            {t(media.status === 'live' ? 'Camera connected' : media.status === 'requesting' ? 'Starting camera' : media.status === 'unavailable' ? 'Camera unavailable' : 'Camera off')}
            {media.status === 'live' && affect.preview && media.trackingStatus === 'seeking' ? ` · ${t('Looking for a face')}` : ''}
          </div>
        </div>
        <div className="affect-summary">
          <h3>{t('What the sensors see')}</h3>
          <p>{t('These are cues, not a measure of how you feel.')}</p>
          {summaries.map(({ id, icon: Icon, status: [label, note] }) => <div className="affect-summary-row" key={id}>
            <div className="affect-summary-top"><Icon size={18} aria-hidden="true"/>{toggle(id)}</div>
            <div className="affect-summary-status" role="status">
              <strong>{t(label)}</strong>{note && <span>{t(note)}</span>}
            </div>
            {id === 'voice' && voice?.hasSpeech &&
              <p className="affect-voice-pitch">{Number.isFinite(voice.f0)
                ? <>{t('Estimated pitch')}: <strong>{Math.round(voice.f0)} Hz</strong></>
                : t('Pitch could not be measured in this sample.')}</p>}
            {id === 'voice' && delivery && <p className="affect-voice-delivery">{t(deliveryCopy[delivery])}</p>}
            {id === 'face' && affect.desktopModelsAvailable
              && (affect.packs?.fer === false || affect.faceModelCheck === 'failed') &&
              <button type="button" className="button affect-model-retry" data-gesture
                disabled={affect.faceModelCheck === 'checking'}
                onClick={affect.retryFaceModel}>
                {t(affect.faceModelCheck === 'checking' ? 'Checking model…' : 'Retry expression model')}
              </button>}
          </div>)}
        </div>
      </div>
      <section className="affect-combined" aria-label={t('Face and voice result')}>
        <h3>{t('Face and voice result')}</h3>
        <div className="affect-summary-status" role="status">
          {result ? <><strong>{result[0]}</strong><span>{result[1]}</span>{result[2] && <span>{result[2]}</span>}</> : <span>{t(affect.voiceReadback
            ? 'The microphone is paused for readback.'
            : affect.toggles.cameraVision && affect.toggles.voiceTone
              ? 'Face the camera, say a short phrase in your usual voice, then pause.'
              : 'Turn on Face and eyes and Voice tone to compare both cues.')}</span>}
        </div>
        <ReaderSpeech text={readbackText} label="Read result aloud" t={t}
          language={language} speechActive={affect.paused || otherAudioInput}
          beforeReadBack={() => {
            if (beforeResultRead() === false) return false
            const release = affect.pauseVoiceForReadback()
            if (release) spokenResult.current = result
            return release
          }}/>
      </section>
      <div className="affect-device-column">
        <CameraSourcePicker media={media} label={t('Camera source')} t={t}/>
        <MicrophonePicker id={microphoneId} onChange={onMicrophoneChange}
          active={microphoneLease.isBusy()} canSwitchWhileActive={microphoneLease.isOwnedBy('affect')}
          label={t('Microphone source')} t={t}/>
        {microphoneLease.isBusy() && !microphoneLease.isOwnedBy('affect') &&
          <p className="affect-input-status" role="status">{t('Microphone busy. Finish the current microphone activity before switching sources.')}</p>}
        <div className="affect-mic-level">
          <div className="affect-mic-level-label"><strong>{t('Microphone input level')}</strong>
            <span>{t(affect.paused && affect.toggles.voiceTone ? 'Paused' : captureLabel[affect.voiceCapture] || 'Off')}</span>
          </div>
          <Meter label={t('Microphone input level')} percent={affect.voiceCapture === 'live' ? Math.round(affect.micLevel * 100) : null}/>
          <p role="status">{t(affect.voiceBlocked || (affect.voiceCapture === 'paused' ? 'The microphone is paused for readback.' : affect.voiceCapture === 'live'
            ? 'Input level is separate from speech signal quality.' : captureLabel[affect.voiceCapture] === 'Starting'
              ? 'Allow microphone access to see its input level.' : affect.paused && affect.toggles.voiceTone
                ? 'The microphone input is paused.' : 'Turn on Voice tone to test the microphone.'))}</p>
        </div>
      </div>
    </section>
    <section className="affect-panel affect-self" aria-label={t('Compare with how you feel')}>
      <div>
        <h2>{t('How you feel')}</h2>
        <p>{t('Only you can say how you feel. If you like, note how much pressure you feel right now.')}</p>
      </div>
      <div className="actions" role="group" aria-label={t('Pressure')}>
        {[['low', 'Low'], ['moderate', 'Moderate'], ['high', 'High']].map(([id, label]) =>
          <button type="button" className="button affect-choice" data-gesture key={id} aria-pressed={affect.selfReport === id} onClick={() => affect.setSelfReport(affect.selfReport === id ? null : id)}>{t(label)}</button>)}
      </div>
      {reading?.comparison && <p className="soft" role="status">{t(reading.comparison)}</p>}
      {Number.isFinite(reading?.stress) &&
        <button type="button" className="button affect-mismatch" data-gesture onClick={affect.markMismatch}>{t('This reading does not match')}</button>}
      {affect.mismatch && <p className="soft" role="status">{t('Baseline updates are paused because this reading did not match.')}</p>}
    </section>
    <section className="affect-panel affect-details">
      <button type="button" className="button affect-disclosure" data-gesture aria-expanded={showDetails}
        aria-controls={detailsId} onClick={() => setShowDetails(open => !open)}>
        {t(showDetails ? 'Hide expression scores and signal details' : 'View expression scores and signal details')}
        <ChevronDown size={20} aria-hidden="true"/>
      </button>
      <div id={detailsId} hidden={!showDetails}>
        {showDetails && <>
          <section className="affect-emotion-levels" aria-label={t('Emotion signals')}>
            <h2>{t('Emotion signals')}</h2>
            <p>{t('Facial-expression scores show how closely the image matches the model’s patterns, not how you feel.')}</p>
            <div className="affect-emotion-sources">
              <div className="affect-emotion-source">
                <h3>{t('Facial expression')}</h3>
                <p className="affect-emotion-note">{t(summaries[0].status[0])}</p>
                {expressionScores.length > 0 && <div className="affect-emotion-score-list">
                  {expressionScores.map(({ label, score }) => {
                    const name = t(labelOf(label))
                    const percent = Math.round(score * 100)
                    return <div className="affect-emotion-score" key={label}>
                      <div className="affect-emotion-score-label"><span>{name}</span><strong>{percent}%</strong></div>
                      <Meter label={`${name} · ${t('Expression match')}`} percent={percent}/>
                    </div>
                  })}
                </div>}
              </div>
              <div className="affect-emotion-source">
                <h3>{t('Voice tone')}</h3>
                <p className="affect-emotion-note">{t(summaries[1].status[0])}</p>
                <p>{t('The voice model gives a label, not a score. One phrase can show a match with the face; voice alone needs two matching phrases.')}</p>
              </div>
            </div>
          </section>
          <section className="affect-technical" aria-label={t('Signal quality')}>
            <h2>{t('Signal quality')}</h2>
            <div className="affect-channels">
              {Object.entries(sensorCopy).map(([id, [title, copy]]) => {
                const on = affect.toggles[sensorToggleKey[id]]
                const channel = !affect.paused && on ? channels[id] : null
                const percent = Number.isFinite(channel?.sqi) ? Math.round(channel.sqi * 100) : null
                return <div className="affect-channel" key={id}>
                  <div className="affect-channel-copy"><h3>{t(title)}</h3><p>{t(copy)}</p></div>
                  {(id === 'rppg' || id === 'typing') && toggle(id)}
                  <div className="affect-channel-quality">
                    <Meter label={`${t(title)} ${t('signal quality')}`} percent={percent}/>
                    <p>{percent === null ? t(on ? affect.paused ? 'Paused' : 'Waiting for a clear signal' : 'Off') : `${percent}%`}
                      {channel?.detail ? ` · ${t(channel.detail)}` : ''}</p>
                  </div>
                </div>
              })}
            </div>
            <h3>{t('Sensor readings')}</h3>
            <div className="affect-meters">
              {[['Load', reading?.stress, 0, 100], ['Valence', reading?.valence, -1, 1], ['Arousal', reading?.arousal, 0, 1]].map(([name, value, min, max]) =>
                <div key={name}>
                  <span>{t(name)}</span>
                  {Number.isFinite(value)
                    ? <><strong>{name === 'Load' ? Math.round(value) : value.toFixed(2)}</strong>
                      <div className="affect-meter" aria-hidden="true"><span style={{ width: meter(value, min, max) + '%' }}/></div></>
                    : <span className="affect-no-reading">{t('No reading')}</span>}
                </div>)}
            </div>
            {pack && (pack.rppg === false || pack.fer === false || pack.voice === false) &&
              <p>{t('Some local models are not installed. Live preview and device controls are still available.')}</p>}
          </section>
          <section className="affect-technical" aria-label={t('Baseline')}>
            <h2>{t('Your baseline')}</h2>
            <p>{t('A one-minute calm sample teaches the checker your own resting pattern for this time of day. It stores numbers only.')}</p>
            {phase && <p role="status">{t(phase.label)} · {phase.elapsed} / {phase.total}s</p>}
            <div className="actions">
              <button type="button" className="button primary" data-gesture onClick={phase ? affect.stopCalibration : affect.startCalibration}>
                {t(phase ? 'Stop baseline' : 'Start 60-second baseline')}
              </button>
              <button type="button" className="button" data-gesture onClick={affect.resetBaseline}>{t('Reset baseline')}</button>
            </div>
          </section>
        </>}
      </div>
    </section>
    <div className="actions">
      <button type="button" className="button" data-gesture onClick={() => openApp('stillvoice')}>{t('Open StillVoice')}</button>
      <button type="button" className="button" data-gesture onClick={() => openApp('reset')}>{t('Open Reset Room')}</button>
      <button type="button" className="button" data-gesture aria-pressed={quiet} onClick={() => onQuiet(!quiet)}>{t(quiet ? 'Turn off Quiet View' : 'Turn on Quiet View')}</button>
      <button type="button" className="button" data-gesture aria-pressed={affect.showTray} onClick={() => affect.setShowTray(!affect.showTray)}>{t(affect.showTray ? 'Hide taskbar status' : 'Show taskbar status')}</button>
    </div>
  </div>
}
