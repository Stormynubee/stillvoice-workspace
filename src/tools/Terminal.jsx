import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderOpen, Mic, SquareTerminal } from 'lucide-react'
import { draftOf, editDocument, newDraft } from '../core/workspace.mjs'
import { prepareTerminalDraft } from '../core/terminal-draft.mjs'
import { useDictation } from '../media.js'
import { useTerminalSession } from './useTerminalSession.js'
import './terminal.css'

export default function Terminal({ onReturn, onMicrophone, microphoneLease, microphoneId, speechActive, stopAudio }) {
  const host = useRef(null)
  const returnButton = useRef(null)
  const [screenReader, setScreenReader] = useState(true)
  const [scrollback, setScrollback] = useState(1000)
  const [commandState, setCommandState] = useState(() => newDraft({ drafts: [] }, 'Terminal command'))
  const commandRef = useRef(commandState)
  const [review, setReview] = useState(null)
  const [draftStatus, setDraftStatus] = useState('')
  const [spokenDictation, setSpokenDictation] = useState(false)
  const command = draftOf(commandState)
  const edit = useCallback(action => {
    const next = editDocument(commandRef.current, action)
    commandRef.current = next
    setCommandState(next)
    if (action.type !== 'select') setReview(null)
  }, [])
  const stagePaste = useCallback(text => {
    if (!prepareTerminalDraft(text)) {
      setDraftStatus('Use a plain-text command under 16 KB.')
      return
    }
    edit({ type: 'replace', body: text, start: text.length, end: text.length })
    setDraftStatus('Multiline paste is in the command draft. Review it before running.')
  }, [edit])
  const terminal = useTerminalSession({ host, returnButton, screenReader, scrollback, stagePaste })
  const dictation = useDictation({
    stopAudio, edit, getDraft: () => terminal.session ? draftOf(commandRef.current) : null,
    recorderActive: speechActive, microphoneId, microphoneLease,
  })

  useEffect(() => {
    const request = () => setSpokenDictation(true)
    window.addEventListener('stillvoice:terminal-dictation', request)
    return () => window.removeEventListener('stillvoice:terminal-dictation', request)
  }, [])
  useEffect(() => {
    onMicrophone?.(dictation.active)
    return () => onMicrophone?.(false)
  }, [dictation.active, onMicrophone])
  useEffect(() => {
    window.addEventListener('stillvoice:stop-microphone', dictation.discard)
    return () => window.removeEventListener('stillvoice:stop-microphone', dictation.discard)
  }, [dictation.discard])
  useEffect(() => {
    if (!terminal.session && dictation.active) dictation.discard()
  }, [terminal.session, dictation.active, dictation.discard])
  useEffect(() => {
    if (!spokenDictation || speechActive) return
    setSpokenDictation(false)
    if (terminal.session) void dictation.start()
    else setDraftStatus('Start a shell before dictating a command.')
  }, [spokenDictation, speechActive, terminal.session, dictation.start])

  async function runDraft() {
    const prepared = prepareTerminalDraft(command.body)
    if (!terminal.session || !prepared) {
      setDraftStatus('Open a shell and enter a plain-text command under 16 KB.')
      return
    }
    const id = terminal.session.id
    if (prepared.lines > 1 && (review?.id !== id || review?.data !== prepared.data)) {
      setReview({ id, ...prepared })
      setDraftStatus('Review all ' + prepared.lines + ' lines and confirm below.')
      return
    }
    setReview(null)
    dispatchEvent(new CustomEvent('stillvoice:terminal-busy', { detail: true }));
    const sent = await terminal.write(prepared.data);
    dispatchEvent(new CustomEvent('stillvoice:terminal-busy', { detail: false }));
    if (sent) {
      setDraftStatus('Command sent to ' + terminal.session.shell + '.')
      terminal.focus()
    }
  }

  return <section className="app-page terminal-page">
    <header className="terminal-heading">
      <div>
        <h1><SquareTerminal size={22} aria-hidden="true" /> Terminal</h1>
        {terminal.session && <p className="terminal-directory"><strong>{terminal.session.shell}</strong> · <span>{terminal.session.cwd}</span></p>}
      </div>
      <button ref={returnButton} className="button" type="button" data-gesture onClick={onReturn}>Return to workspace</button>
    </header>
    <div className="terminal-toolbar">
      {terminal.session ? <>
        <button className="button" type="button" data-gesture onClick={terminal.focus}>Focus shell</button>
        <button className="button" type="button" data-gesture onClick={() => { dictation.discard(); void terminal.close() }}>Close session</button>
      </> : <>
        <button className="button primary" type="button" data-gesture disabled={terminal.opening || !terminal.available}
          onClick={() => void terminal.start(false)}>Start shell</button>
        <button className="button" type="button" data-gesture disabled={terminal.opening || !terminal.available}
          onClick={() => void terminal.start(true)}><FolderOpen size={17} aria-hidden="true" /> Start in folder</button>
        {terminal.hasDesktop && <button className="button" type="button" data-gesture disabled={terminal.opening}
          onClick={() => void terminal.openSystem()}>Open system terminal</button>}
      </>}
      <label className="terminal-check"><input type="checkbox" checked={screenReader} onChange={event => setScreenReader(event.target.checked)} /> Screen reader</label>
      <label className="terminal-select">Scrollback <select value={scrollback} onChange={event => setScrollback(Number(event.target.value))}>
        <option value={250}>250 lines</option><option value={1000}>1,000 lines</option><option value={3000}>3,000 lines</option>
      </select></label>
    </div>
    <div className="terminal-surface">
      <div className="terminal-strip">
        <p role="status">{terminal.status || (terminal.available ? 'Start a local shell when ready.'
          : terminal.hasDesktop ? 'Integrated terminal is unavailable here. Use the system terminal.'
            : 'Terminal is available in the desktop app.')}</p>
        {terminal.session && <span><kbd>F6</kbd> for workspace controls</span>}
      </div>
      <div ref={host} className="terminal-viewport" aria-label="Terminal output" />
    </div>
    <section className="terminal-draft" aria-labelledby="terminal-draft-title">
      <h2 id="terminal-draft-title">Command draft</h2>
      <label className="terminal-draft-label">Review command text
        <textarea value={command.body} maxLength={16384} spellCheck={false} rows={3}
          onChange={event => edit({
            type: 'replace', body: event.currentTarget.value,
            start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd,
          })}
          onSelect={event => edit({ type: 'select', start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })} />
      </label>
      <div className="actions">
        <button className="button" type="button" data-gesture disabled={!terminal.session || speechActive}
          onClick={dictation.active ? dictation.stop : () => void dictation.start()}>
          <Mic size={16} aria-hidden="true" /> {dictation.active ? 'Stop command dictation' : 'Dictate command'}
        </button>
        <button className="button primary" type="button" data-gesture disabled={!terminal.session || !command.body.trim()}
          onClick={() => void runDraft()}>{review ? 'Run ' + review.lines + ' reviewed lines' : 'Run command'}</button>
      </div>
      {dictation.transcript && <div className="terminal-transcript">
        <label>Review dictated command
          <textarea value={dictation.transcript} onChange={event => dictation.setTranscript(event.target.value)} rows={2} />
        </label>
        <div className="actions">
          <button className="button" type="button" data-gesture onClick={dictation.apply}>Insert into command draft</button>
          <button className="button" type="button" data-gesture onClick={dictation.discard}>Discard transcript</button>
        </div>
      </div>}
      {dictation.message && <p className="soft" role="status">{dictation.message}</p>}
      <p className="soft" role="status">{draftStatus || 'Commands in this draft run when you choose Run command.'}</p>
    </section>
  </section>
}
