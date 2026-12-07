import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Mic, Square, Trash2 } from 'lucide-react'
import { download, filename, filesChanged, newId, removeRecord, storeRecord, useLocalRecords } from './tool-shared.js'

const RECORD_LIMIT = 10 * 60 * 1000
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']

function durationLabel(milliseconds) {
  const seconds = Math.round(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function AudioClip({ recording }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(recording.blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [recording.blob])
  return url ? <audio controls preload="metadata" src={url} aria-label={recording.title} /> : null
}

export default function Recorder({ speechActive, microphoneId, microphoneLease, onRecorderActivity, beforeReadBack }) {
  const active = useRef(null)
  const pendingStart = useRef(false)
  const pendingLease = useRef(null)
  const generation = useRef(0)
  const alive = useRef(false)
  const activity = useRef(null)
  const [status, setStatus] = useState('idle')
  const [message, setMessage] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [title, setTitle] = useState('')
  const [removeId, setRemoveId] = useState('')
  const { records, storageError } = useLocalRecords('recordings')
  useEffect(() => { activity.current = onRecorderActivity }, [onRecorderActivity])

  const stop = useCallback(() => {
    ++generation.current
    const capture = active.current
    if (!capture) {
      pendingLease.current?.()
      pendingLease.current = null
      if (pendingStart.current && alive.current) {
        setStatus('idle')
        setMessage('Recording canceled.')
      }
      pendingStart.current = false
      return
    }
    if (capture.stopping) return
    capture.stopping = true
    clearTimeout(capture.limit)
    if (capture.recorder.state !== 'inactive') capture.recorder.stop()
    capture.stream.getTracks().forEach((track) => track.stop())
    capture.releaseMic()
    activity.current?.(false)
    if (alive.current) setStatus('saving')
  }, [])

  useEffect(() => {
    alive.current = true
    window.addEventListener('stillvoice:stop-microphone', stop)
    return () => {
      alive.current = false
      window.removeEventListener('stillvoice:stop-microphone', stop)
      stop()
    }
  }, [stop])

  useEffect(() => {
    if (speechActive) stop()
  }, [speechActive, stop])

  useEffect(() => {
    if (status !== 'recording') return undefined
    const interval = setInterval(() => {
      if (active.current) setElapsed(Date.now() - active.current.startedAt)
    }, 1000)
    return () => clearInterval(interval)
  }, [status])

  async function start() {
    if (speechActive || active.current || status !== 'idle') return
    if (beforeReadBack?.() === false) return
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
      setMessage('Recording is unavailable in this browser.')
      return
    }
    const releaseMic = microphoneLease ? microphoneLease.acquire('recorder') : () => {}
    if (!releaseMic) {
      setMessage('Finish the current microphone activity before recording.')
      return
    }
    pendingLease.current = releaseMic
    const request = ++generation.current
    pendingStart.current = true
    setStatus('requesting')
    setMessage('Waiting for microphone permission…')
    let stream
    try {
      const audio = microphoneId ? { deviceId: { exact: microphoneId } } : true
      stream = await navigator.mediaDevices.getUserMedia({ audio, video: false })
      if (!alive.current || request !== generation.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      pendingStart.current = false
      pendingLease.current = null
      const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const take = { recorder, stream, releaseMic, parts: [], startedAt: Date.now(), title: title.trim(), stopping: false }
      active.current = take
      recorder.ondataavailable = (event) => { if (event.data.size) take.parts.push(event.data) }
      recorder.onerror = () => {
        take.error = true
        if (alive.current) setMessage('The recording was interrupted.')
        stop()
      }
      recorder.onstop = async () => {
        clearTimeout(take.limit)
        stream.getTracks().forEach((track) => track.stop())
        releaseMic()
        if (!take.stopping) activity.current?.(false)
        if (alive.current) setStatus('saving')
        try {
          const blob = new Blob(take.parts, { type: recorder.mimeType || take.parts[0]?.type || 'audio/webm' })
          if (!take.error && blob.size) {
            await storeRecord('recordings', { id: newId(), title: take.title || `Recording ${new Date(take.startedAt).toLocaleString()}`, blob, createdAt: take.startedAt, duration: Date.now() - take.startedAt })
            filesChanged('recordings')
            if (alive.current) setMessage('Recording saved on this device.')
          } else if (!take.error && alive.current) setMessage('No audio was captured.')
        } catch (error) {
          if (alive.current) setMessage(error.message || 'Could not save the recording.')
        } finally {
          if (active.current === take) active.current = null
          if (alive.current) setStatus('idle')
        }
      }
      recorder.start(1000)
      take.limit = setTimeout(stop, RECORD_LIMIT)
      activity.current?.(true)
      setElapsed(0)
      setStatus('recording')
      setMessage('Microphone on.')
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop())
      releaseMic()
      if (alive.current && request === generation.current) {
        pendingLease.current = null
        pendingStart.current = false
        active.current = null
        setStatus('idle')
        setMessage(error.name === 'NotAllowedError' ? 'Microphone permission was denied. You can change it in the browser.' : 'A microphone could not be opened.')
      }
    }
  }

  async function remove(id) {
    try {
      await removeRecord('recordings', id)
      setRemoveId('')
      setMessage('Recording removed.')
      filesChanged('recordings')
    } catch (error) {
      setMessage(error.message || 'Could not remove the recording.')
    }
  }

  return (
    <section className="tool-page" aria-label="Recorder">
      <div className="tool-card tool-record-panel">
        <label className="tool-field">Recording title<input value={title} onChange={(event) => setTitle(event.target.value)} disabled={status !== 'idle'} maxLength={80} placeholder="Optional" /></label>
        <div className="tool-actions">
          {status === 'recording' || status === 'requesting' ? (
            <button className="button" onClick={stop}><Square size={17} aria-hidden="true" />{status === 'recording' ? 'Stop recording' : 'Cancel'}</button>
          ) : <button className="button" onClick={start} disabled={status !== 'idle' || speechActive || Boolean(storageError)}><Mic size={18} aria-hidden="true" />{status === 'saving' ? 'Saving…' : 'Record audio'}</button>}
          {status === 'recording' && <output className="tool-record-time" aria-live="off">{durationLabel(elapsed)}</output>}
        </div>
        <p className="tool-muted">{speechActive ? 'Stop dictation before recording.' : 'Recording stops when you close Recorder. Clips stay on this device.'}</p>
      </div>
      <p className="tool-status" role="status">{storageError || message}</p>
      <div className="tool-section">
        <h3>Saved recordings</h3>
        {records.map((record) => (
          <article className="tool-row tool-audio-row" key={record.id}>
            <div className="tool-file-label"><Mic size={19} aria-hidden="true" /><div><strong>{record.title}</strong><small>{durationLabel(record.duration)}</small></div></div>
            <AudioClip recording={record} />
            <div className="tool-actions">
              <button className="button secondary tool-icon" aria-label={`Download ${record.title}`} onClick={() => {
                const extension = record.blob.type.includes('mp4') ? 'm4a' : record.blob.type.includes('ogg') ? 'ogg' : 'webm'
                download(record.blob, `${filename(record.title)}.${extension}`)
              }}><Download size={18} aria-hidden="true" /></button>
              {removeId === record.id ? <>
                <button className="button secondary" onClick={() => remove(record.id)}>Remove recording</button>
                <button className="button secondary" onClick={() => setRemoveId('')}>Cancel</button>
              </> : <button className="button secondary tool-icon" aria-label={`Remove ${record.title}`} onClick={() => setRemoveId(record.id)}><Trash2 size={18} aria-hidden="true" /></button>}
            </div>
          </article>
        ))}
        {!records.length && <p className="tool-muted">Your recorded clips will appear here.</p>}
      </div>
    </section>
  )
}
