import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Clock3, Headphones, Mic, Plus, Square, Volume2 } from 'lucide-react';
import { makeStudyTask, nowDate, remainingMs, timeLabel } from './core/workspace.mjs';
import { emitStuck } from './companion/stuck/events.mjs';
import { meditation, quietPoem } from './media.js';
import CitationLink from './tools/CitationLink.jsx';
import { AppIcon } from './PaperIcons.jsx';

export function Study({ state, update, onWriteTask, onFocus }) {
  const [view, setView] = useState('today');
  const [title, setTitle] = useState('');
  const [course, setCourse] = useState('');
  const [date, setDate] = useState(nowDate);
  const [adding, setAdding] = useState(false);
  const endOfWeek = new Date();
  endOfWeek.setDate(endOfWeek.getDate() + 7);
  const weekDate = new Date(endOfWeek.getTime() - endOfWeek.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const tasks = state.tasks.filter(task => view === 'today' ? task.date <= nowDate() : task.date <= weekDate)
    .slice().sort((a, b) => Number(a.completed) - Number(b.completed) || a.date.localeCompare(b.date));
  function createTask(event) {
    event.preventDefault();
    if (!title.trim()) return;
    const task = makeStudyTask({ title, course, date });
    update(previous => ({ ...previous, tasks: [...previous.tasks, task] }));
    setTitle(''); setCourse(''); setAdding(false);
  }
  function changeTask(id, callback) {
    update(previous => ({ ...previous, tasks: previous.tasks.map(task => task.id === id ? callback(task) : task) }));
  }
  return <div className="app-page study-page">
    <div className="view-heading"><div><p className="overline">STUDY</p><h1>{view === 'today' ? 'Today' : 'This week'}</h1></div>
      <button className="button icon-button" type="button" title="Add assignment" aria-label="Add assignment" data-gesture onClick={() => setAdding(!adding)}><Plus size={21}/></button></div>
    <div className="segmented">
      <button type="button" data-voice-nav="study-today" aria-pressed={view === 'today'} data-gesture onClick={() => setView('today')}>Today</button>
      <button type="button" data-voice-nav="study-week" aria-pressed={view === 'week'} data-gesture onClick={() => setView('week')}>This week</button>
    </div>
    {adding && <form className="inside-form" onSubmit={createTask}>
      <label>Assignment<input required maxLength={100} value={title} onChange={e => setTitle(e.target.value)}/></label>
      <div className="form-row"><label>Course<input maxLength={80} value={course} onChange={e => setCourse(e.target.value)}/></label>
        <label>Due date<input type="date" required value={date} onChange={e => setDate(e.target.value)}/></label></div>
      <button className="button primary" data-gesture>Add assignment</button>
    </form>}
    {tasks.length === 0 && <p className="soft">No assignments in this view. Add one to start.</p>}
    <div className="task-list">{tasks.map(task => <div key={task.id} className="task">
      <div className="task-row"><label className="task-label">
        <input type="checkbox" data-gesture checked={task.completed} onChange={() => { emitStuck('task-progress', 'study', task.id); changeTask(task.id, item => ({ ...item, completed: !item.completed })); }}/>
        <span><strong>{task.title}</strong><small>{[task.course, task.date === nowDate() ? 'Today' : task.date].filter(Boolean).join(' · ')}</small></span>
      </label><button type="button" data-voice-nav={'study-draft:' + task.id} className="button icon-button" data-gesture
        aria-label={'Open draft for ' + task.title} title="Open draft" onClick={() => { emitStuck('task', 'study', task.id); onWriteTask(task); }}><ChevronRight size={19}/></button></div>
      {task.checklist?.length > 0 && <div className="task-checks">{task.checklist.map((item, index) => <label key={index}>
        <input type="checkbox" data-gesture checked={typeof item === 'object' && item.done} onChange={() => changeTask(task.id, current => ({ ...current, checklist: current.checklist.map((entry, itemIndex) => itemIndex === index ? (typeof entry === 'string' ? { text: entry, done: true } : { ...entry, done: !entry.done }) : entry) }))}/>
        {typeof item === 'string' ? item : item.text}
      </label>)}</div>}
    </div>)}</div>
    <footer className="study-focus"><div><strong><Clock3 size={18}/> {state.focus.settings.focus} min</strong><small>Focus session</small></div>
      <button className="button primary" data-gesture onClick={() => onFocus(tasks.find(t => !t.completed)?.id)}>{state.focus.status === 'running' ? 'Open focus' : 'Start focus'}</button></footer>
  </div>;
}

export function Write({ draft, drafts, onSelectDraft, edit, onTitle, onNew, onRead, onBreak, dictation, Keyboard, gestureMode, saveFailed, keyboardOptions, onPractice, onSaveBookmark, openSource, passageStatus, checkIn = null }) {
  const field = useRef(null);
  const [keyboard, setKeyboard] = useState(null);
  const [journalStatus, setJournalStatus] = useState('');
  const showKeys = keyboard ?? gestureMode;
  useLayoutEffect(() => {
    if (!field.current || !draft) return;
    field.current.setSelectionRange(draft.selectionStart, draft.selectionEnd);
  }, [draft?.id, draft?.body, draft?.selectionStart, draft?.selectionEnd]);
  if (!draft) return <div className="app-page"><h1>Write</h1><button className="button primary" data-gesture onClick={onNew}>New draft</button></div>;
  return <div className="app-page write-page">
    <div className="view-heading"><h1>Write</h1><span role="status" className="soft">{saveFailed ? 'Save failed — export your work' : 'Saved locally'}</span></div>
    <div className="write-layout">
      <aside className="write-drafts" aria-label="Writing drafts">
        <h2>Drafts</h2>
        {drafts.map(item => <button className="button" key={item.id} data-gesture
          aria-current={item.id === draft.id ? 'true' : undefined}
          onClick={() => onSelectDraft(item.id)}><AppIcon id="files" size={20}/><span>{item.title || 'Untitled draft'}</span></button>)}
      </aside>
      <div className="write-manuscript">
    <input className="draft-title" value={draft.title} aria-label="Draft title" maxLength={100} onChange={e => onTitle(e.target.value)}/>
    <CitationLink key={draft.id} citation={draft.citation} openSource={openSource}/>
    <textarea ref={field} className="writing-area" aria-label="Draft" maxLength={200000}
      value={draft.body}
      onChange={e => edit({ type: 'replace', body: e.target.value, start: e.target.selectionStart, end: e.target.selectionEnd })}
      onSelect={e => edit({ type: 'select', start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd })}/>
    <div className="actions write-actions">
      <button className="button" data-gesture onClick={dictation.active ? dictation.stop : dictation.start}><span>{dictation.active ? <Square size={16}/> : <Mic size={17}/>}</span>{dictation.active ? 'Stop dictation' : 'Dictate'}</button>
      <button className="button" data-gesture onClick={onRead}><Volume2 size={18}/> Read back</button>
      <button className="button" data-gesture onClick={onBreak}><Headphones size={18}/> Take a break</button>
      <button type="button" data-voice-nav="write-keyboard" className="button" data-gesture aria-pressed={showKeys} onClick={() => setKeyboard(!showKeys)}>Gesture keyboard</button>
      <button type="button" data-voice-nav="write-practice" className="button" data-gesture onClick={onPractice}>Typing Practice</button>
      {onSaveBookmark && <button className="button" data-gesture onClick={async () => {
        try { await onSaveBookmark(); setJournalStatus('Draft position saved in Journal.'); }
        catch (error) { setJournalStatus(error.message || 'The draft position could not be saved.'); }
      }}>Save position to Journal</button>}
    </div>
    {checkIn}
    {journalStatus && <p className="soft" role="status">{journalStatus}</p>}
    {passageStatus && <p className="soft" role="status">{passageStatus}</p>}
    {dictation.message && <p className="soft" role="status">{dictation.message}</p>}
    {dictation.transcript && <div className="inside-form"><label>Review dictated text<textarea value={dictation.transcript} onChange={e => dictation.setTranscript(e.target.value)}/></label><div className="actions">
      <button className="button primary" data-gesture onClick={dictation.apply}>Insert text</button><button className="button" data-gesture onClick={dictation.discard}>Discard</button>
    </div></div>}
    {showKeys && <Keyboard onAction={edit} draft={draft} {...keyboardOptions}/>}
      </div>
    </div>
  </div>;
}

const phaseLabels = { focus: 'Focus time', break: 'Short break', 'long-break': 'Long break' };

export function Focus({ timer, date, act, tasks, onWrite, checkIn = null }) {
  const [settings, setSettings] = useState(false);
  const value = remainingMs(timer, date);
  const label = timer.mode === 'pomodoro' ? phaseLabels[timer.phase] : timer.mode === 'countdown' ? 'Countdown' : 'Stopwatch';
  return <div className="app-page focus-page">
    <div className="view-heading"><h1>Focus</h1><button className="button" data-gesture aria-expanded={settings} onClick={() => setSettings(!settings)}>Edit durations</button></div>
    <div className="segmented">{[['pomodoro', 'Pomodoro'], ['countdown', 'Timer'], ['stopwatch', 'Stopwatch']].map(([id, name]) =>
      <button key={id} aria-pressed={timer.mode === id} disabled={timer.status === 'running'} data-gesture onClick={() => act('set-mode', { mode: id })}>{name}</button>)}</div>
    <div className="timer-face"><p>{label}</p><time aria-label={label + ' ' + timeLabel(value, timer.mode === 'stopwatch')}>{timeLabel(value, timer.mode === 'stopwatch')}</time>
      <p className="soft" role="status">{timer.status === 'finished' ? 'Session finished' : timer.status === 'paused' ? 'Paused' : timer.mode === 'pomodoro' ? timer.completed + ' sessions completed' : timer.status === 'running' ? 'Running' : 'Ready'}</p></div>
    <div className="actions focus-actions">
      {timer.status === 'running' ? <button className="button primary" data-gesture onClick={() => act('pause')}>Pause</button>
        : timer.status === 'finished' ? <button className="button primary" data-gesture onClick={() => act('next')}>{timer.mode !== 'pomodoro' ? 'Reset' : timer.phase === 'focus' ? 'Set up break' : 'Return to work'}</button>
        : <button className="button primary" data-gesture onClick={() => act('start')}>{timer.status === 'paused' ? 'Resume' : 'Start'}</button>}
      {timer.status !== 'idle' && <button className="button" data-gesture onClick={() => act('end')}>End</button>}
      {timer.mode === 'pomodoro' && timer.status !== 'finished' && <button className="button" data-gesture onClick={() => act('skip')}>Skip phase</button>}
    </div>
    {checkIn}
    <div className="focus-task"><label>Linked assignment<select value={timer.taskId || ''} onChange={e => act('task', { taskId: e.target.value })}><option value="">None</option>
      {tasks.map(task => <option value={task.id} key={task.id}>{task.title}</option>)}</select></label>
    {tasks.some(t => t.id === timer.taskId) && <button className="button" data-gesture onClick={() => onWrite(tasks.find(t => t.id === timer.taskId))}>Open draft</button>}</div>
    {settings && <form className="inside-form" onSubmit={event => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(event.currentTarget));
      act('configure', payload); setSettings(false);
    }}>
      <div className="form-row">
        {timer.mode === 'countdown' ? <label>Timer minutes<input type="number" name="minutes" min="1" max="180" defaultValue={Math.round(timer.durationMs / 60000)}/></label>
          : Object.entries(phaseLabels).map(([phase, text]) => <label key={phase}>{text}<input type="number" name={phase} min="1" max="180" defaultValue={timer.settings[phase]}/></label>)}
      </div><button className="button primary" data-gesture>Save durations</button>
    </form>}
  </div>;
}

export function StillVoice({ sound, onResume, volume, setVolume, reduced }) {
  const [length, setLength] = useState(1);
  return <div className="app-page stillvoice-page">
    <button type="button" data-voice-nav="stillvoice-resume" className="button back-button" data-gesture onClick={onResume}><ArrowLeft size={18}/> Resume workspace</button>
    <div className="still-title"><div aria-hidden="true" className={'still-mark' + (sound.active && !reduced ? ' gently-breathe' : '')}><span/></div>
      <h1>Take a breath.</h1><p className="soft">Your work is saved for when you return.</p></div>
    <div className="sound-choices">
      {[['silence', 'Silence', 'A quiet moment'], ['ambient', 'Ambient', 'Soft, local sound'], ['binaural', 'Binaural audio', 'Stereo headphones'], ['meditation', 'Guided meditation', 'A short spoken session'], ['poem', 'Poem', 'One quiet reading'], ['image', 'Quiet image', 'A still lakeshore']].map(([id, name, description]) =>
        <button className="choice" data-gesture key={id} aria-pressed={sound.selected === id} onClick={() => sound.select(id)}><strong>{name}</strong><small>{description}</small></button>)}
    </div>
    {sound.selected === 'meditation' && <div className="meditation-detail">
      <label>Session length<select value={length} onChange={e => setLength(Number(e.target.value))}><option value={1}>1 minute</option><option value={3}>3 minutes</option><option value={5}>5 minutes</option></select></label>
      <details><summary>Read the transcript</summary>{meditation.map(line => <p key={line}>{line}</p>)}</details>
    </div>}
    {sound.selected === 'poem' && <p className="quiet-poem">{quietPoem}</p>}
    {sound.selected === 'image' && <img className="quiet-image" src="/landscape.png" alt="A still lake reflecting soft light behind a low ridge"/>}
    <div className="actions sound-actions">
      {sound.active ? <button className="button primary" data-gesture onClick={sound.stop}>Stop</button>
        : <button className="button primary" data-gesture onClick={() => sound.play(length)}>{['silence', 'image'].includes(sound.selected) ? 'Begin quiet time' : sound.selected === 'poem' ? 'Read poem aloud' : 'Play'}</button>}
      <label className="volume-label"><Volume2 size={17}/><span>Volume</span><input type="range" min="0" max="1" step=".05" value={volume} onChange={e => setVolume(Number(e.target.value))}/></label>
    </div>
    {sound.selected === 'binaural' && <p className="soft">Use stereo headphones if you want to hear both channels separately. Ambient audio and silence are also available.</p>}
    {sound.message && <p className="soft" role="status">{sound.message}</p>}
  </div>;
}
