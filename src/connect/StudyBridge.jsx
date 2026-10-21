import { useState } from 'react';
import { MAX_STUDY_INSTRUCTION, MAX_STUDY_NOTE } from '../../server/study-wire.mjs';

const demo = 'Save this as a Science note: Compare how fast water evaporates in shade and sunlight. Make it a task and start a ten-minute focus session.';

export function StudyBridgePreview({ preview, send, busy }) {
  const [editing, setEditing] = useState(false);
  const { action } = preview;
  const capture = action.kind === 'capture';
  const task = action.kind === 'task';
  return <section className="sv-connect-card" aria-label="Study Bridge preview">
    <h3>Review before applying</h3>
    <p>{action.kind === 'open' ? `Open ${action.view[0].toUpperCase() + action.view.slice(1)} on the PC.`
      : capture ? `Save a new note in Write${action.task ? ' and link a Study task' : ''}.`
      : task ? 'Create a task in Study.'
      : `${action.operation === 'start' ? 'Start' : action.operation === 'pause' ? 'Pause' : 'Resume'} the Focus timer.`}</p>
    {action.minutes && <p>{action.minutes} minutes. An existing session won’t be reset.</p>}
    {(capture || task) && <strong>{action.title}{action.course ? ` · ${action.course}` : ''}</strong>}
    {capture && <p className="sv-study-note">{preview.note}</p>}
    {preview.transcript && <><strong>Voice transcript</strong><p className="sv-study-note">{preview.transcript}</p></>}
    {editing ? <form className="sv-phone-form" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      if (preview.transcript) {
        void send({ v: 1, type: 'replace', id: preview.id, text: fields.get('transcript') });
        return;
      }
      const minutes = Number(fields.get('minutes')) || undefined;
      const next = capture || task
        ? { kind: action.kind, title: fields.get('title'), ...(fields.get('course') ? { course: fields.get('course') } : {}),
            ...(capture ? { task: fields.get('task') === 'on', ...(minutes ? { minutes } : {}) } : {}) }
        : { kind: 'focus', operation: action.operation, ...(minutes ? { minutes } : {}) };
      void send({ v: 1, type: 'replace', id: preview.id, action: next, ...(capture ? { note: fields.get('note') } : {}) });
    }}>
      {preview.transcript ? <label className="sv-input-label">Correct voice transcript
        <textarea name="transcript" rows={3} required maxLength={MAX_STUDY_INSTRUCTION} defaultValue={preview.transcript}/>
      </label> : <>
      {(capture || task) && <>
        <label className="sv-input-label">{capture ? 'Note title' : 'Task title'}<input name="title" required maxLength={100} defaultValue={action.title}/></label>
        <label className="sv-input-label">Course<input name="course" maxLength={80} defaultValue={action.course}/></label>
      </>}
      {capture && <>
        <label className="sv-input-label">Note<textarea name="note" required maxLength={MAX_STUDY_NOTE} defaultValue={preview.note}/></label>
        <label><input name="task" type="checkbox" defaultChecked={action.task}/> Create linked Study task</label>
      </>}
      {!task && <label className="sv-input-label">Focus minutes (optional)
        <input name="minutes" type="number" min="1" max="120" defaultValue={action.minutes}/>
      </label>}
      </>}
      <div className="sv-phone-actions">
        <button className="sv-connect-primary" data-gesture disabled={busy}>Update preview</button>
        <button className="sv-connect-secondary" type="button" data-gesture onClick={() => setEditing(false)}>Keep current preview</button>
      </div>
    </form> : <div className="sv-phone-actions">
      <button className="sv-connect-primary" type="button" data-gesture disabled={busy}
        onClick={() => send({ v: 1, type: 'confirm', id: preview.id })}>Confirm Study action</button>
      {(capture || task || preview.transcript || action.operation === 'start') && <button className="sv-connect-secondary" type="button" data-gesture disabled={busy}
        onClick={() => setEditing(true)}>Edit preview</button>}
      <button className="sv-connect-secondary" type="button" data-gesture disabled={busy}
        onClick={() => send({ v: 1, type: 'cancel', id: preview.id })}>Cancel preview</button>
    </div>}
  </section>;
}

export function StudyBridgeControls({ bridge, local = false, compact = false }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [inFlight, setInFlight] = useState(false);
  const busy = bridge.busy || inFlight || bridge.available === false;
  async function send(request) {
    if (busy) return;
    setInFlight(true);
    try { await bridge.send(request); } finally { setInFlight(false); }
  }
  return <section className="sv-connect-card sv-study-bridge" aria-label="Study Bridge">
    {!compact && <><h3>Study Bridge</h3>
      <p>Save a note, turn it into a Study task, and start Focus in one request. You can review changes first.</p></>}
    {!bridge.preview && !compact && <form className="sv-phone-form" onSubmit={event => {
      event.preventDefault();
      void send({ v: 1, type: 'propose', text, ...(note.trim() ? { note } : {}) });
    }}>
      <label className="sv-input-label">Study request
        <textarea required rows={3} maxLength={MAX_STUDY_INSTRUCTION} value={text} onChange={event => setText(event.target.value)}
          placeholder={local ? 'Save a Science note: …' : 'Type or use your phone keyboard’s microphone'}/>
      </label>
      <details>
        <summary>Separate note and model help</summary>
        <p>Exact commands work without AI. With cloud help enabled on the PC, start an instruction with “Ask: ”. That instruction goes to Command Code; put your note in the separate box below.</p>
        <label className="sv-input-label">Separate note<textarea rows={3} maxLength={MAX_STUDY_NOTE} value={note} onChange={event => setNote(event.target.value)}/></label>
      </details>
      <div className="sv-phone-actions">
        <button className="sv-connect-primary" data-gesture disabled={busy || !text.trim()}>Preview request</button>
        <button className="sv-connect-secondary" type="button" data-gesture onClick={() => { setText(demo); setNote(''); }}>Use example request</button>
      </div>
    </form>}
    {bridge.preview && <StudyBridgePreview key={bridge.preview.id} preview={bridge.preview} send={send} busy={busy}/>}
    {bridge.message && <p role="status">{bridge.message}</p>}
    {bridge.undoId && <button className="sv-connect-secondary" type="button" data-gesture disabled={busy}
      onClick={() => send({ v: 1, type: 'undo', id: bridge.undoId })}>Undo Study capture</button>}
  </section>;
}
