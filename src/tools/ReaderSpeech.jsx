import { useCallback, useEffect, useRef, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'
import { localReadbackVoice, readbackChunks } from './reader-speech.mjs'

export default function ReaderSpeech({ text, label = 'Read aloud', beforeReadBack, speechActive, readbackVolume = 0.55 }) {
  const current = useRef(null)
  const [reading, setReading] = useState(false)
  const [status, setStatus] = useState('')

  const stop = useCallback((message = 'Reading stopped.') => {
    const run = current.current
    if (!run) return
    current.current = null
    run.synthesis.cancel()
    setReading(false)
    setStatus(message)
  }, [])

  useEffect(() => {
    globalThis.speechSynthesis?.getVoices()
    const interrupt = () => stop()
    globalThis.addEventListener('stillvoice:stop-readback', interrupt)
    return () => {
      globalThis.removeEventListener('stillvoice:stop-readback', interrupt)
      const run = current.current
      current.current = null
      run?.synthesis.cancel()
    }
  }, [stop])

  useEffect(() => {
    if (speechActive) stop('Reading stopped while the microphone is in use.')
  }, [speechActive, stop])

  function read() {
    if (current.current || speechActive) return
    const synthesis = globalThis.speechSynthesis
    if (!synthesis || !globalThis.SpeechSynthesisUtterance) {
      setStatus('Readback is unavailable in this browser. The text is available on screen.')
      return
    }
    const voice = localReadbackVoice(synthesis.getVoices(), navigator.language)
    if (!voice) {
      setStatus('No local voice is available. The text is available on screen.')
      return
    }
    const chunks = readbackChunks(text)
    if (!chunks.length) return
    if (beforeReadBack?.() === false) {
      setStatus('Stop the current audio input before reading aloud.')
      return
    }
    const run = { synthesis, index: 0, utterance: null }
    current.current = run
    setReading(true)
    setStatus('Reading aloud on this device.')

    function next() {
      if (current.current !== run) return
      if (run.index >= chunks.length) {
        current.current = null
        setReading(false)
        setStatus('Finished reading.')
        return
      }
      const utterance = new SpeechSynthesisUtterance(chunks[run.index++])
      run.utterance = utterance
      utterance.voice = voice
      utterance.lang = voice.lang
      utterance.volume = Math.min(1, Math.max(0, readbackVolume))
      utterance.onend = next
      utterance.onerror = (event) => {
        if (current.current !== run) return
        current.current = null
        setReading(false)
        setStatus(['canceled', 'interrupted'].includes(event.error)
          ? 'Reading stopped.' : 'The local voice could not read this text. Try again or read it on screen.')
      }
      try {
        synthesis.speak(utterance)
      } catch {
        current.current = null
        setReading(false)
        setStatus('The local voice could not read this text. Try again or read it on screen.')
      }
    }
    next()
  }

  if (!text?.trim()) return null
  return (
    <div className="tool-toolbar tool-reader-speech">
      <button className="button secondary" data-gesture onClick={reading ? () => stop() : read} disabled={!reading && speechActive}>
        {reading ? <Square size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
        {reading ? 'Stop reading' : label}
      </button>
      <p className="tool-status" role="status">{speechActive && !status ? 'Stop dictation before reading aloud.' : status}</p>
    </div>
  )
}
