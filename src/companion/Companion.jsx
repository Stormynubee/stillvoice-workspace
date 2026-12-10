import { useEffect, useRef, useState } from 'react';
import { companionCopy } from './copy.mjs';
import { companionLine } from './lines.mjs';
import { MEMORY_OFF } from './schema.mjs';
import { companionApi, companionCall, useCompanionStatus } from './client.js';
import CompanionEditor from './CompanionEditor.jsx';
import CompanionFigure from './Figure.jsx';
import { BrainSettings, QuestionCard } from './BrainPanel.jsx';
import { StuckSettings, stuckSelf } from './stuck/StuckHelp.jsx';
import { CalmSettings, openTooMuch } from './calm/CalmKit.jsx';
import { movementOffer } from './calm/session.mjs';
import './companion.css';

const CHIPS = ['quiet mornings', 'reading by the window', 'short breaks'];

export function MemoryJar({ language, status }) {
  const say = label => companionCopy(language, label);
  const [text, setText] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState(status?.memory ? '' : (status?.memoryMessage || MEMORY_OFF));
  async function save(sentence) {
    const result = await companionCall('remember', { text: sentence });
    setNotice(result?.ok ? '' : (result?.message || MEMORY_OFF));
    if (result?.ok) setText('');
  }
  return <div className="companion-jar" aria-label={say('Memory jar')}>
    <h3>{say('Memory jar')}</h3>
    {!status?.memory && <p role="status">{status?.memoryMessage || MEMORY_OFF}</p>}
    {status?.memory && <>
      <div className="companion-choices">
        {CHIPS.map(chip => <button type="button" className="button" data-gesture key={chip} onClick={() => void save('Remember that I like ' + chip + '.')}>{say(chip)}</button>)}
      </div>
      <label>{say('Remember that I like')}<input aria-label={say('Remember that I like')} maxLength={140} value={text} onChange={event => setText(event.target.value)}/></label>
      <button type="button" className="button" data-gesture disabled={text.trim().length < 2} onClick={() => void save('Remember that I like ' + text.trim() + '.')}>{say('Save memory')}</button>
    </>}
      <ul className="companion-memories">
      {(status?.memories || []).map(item => <li key={item.id}>
        <span>{item.text}</span>
        <label className="setting-row">{say('OK to use with AI')}<input type="checkbox" data-gesture checked={item.aiOk === true}
          onChange={event => void companionCall('shareMemory', { id: item.id, aiOk: event.target.checked })}/></label>
        <button type="button" className="button" data-gesture onClick={() => void companionCall('delete', { id: item.id })}>{say('Delete this memory')}</button>
      </li>)}
    </ul>
    {confirm
      ? <button type="button" className="button" data-gesture onClick={() => { setConfirm(false); void companionCall('forget'); }}>{say('Yes, forget memories')}</button>
      : <button type="button" className="button" data-gesture onClick={() => setConfirm(true)}>{say('Forget everything')}</button>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export function CompanionSettings({ language = 'en' }) {
  const say = label => companionCopy(language, label);
  const [status] = useCompanionStatus();
  const [editing, setEditing] = useState(false);
  if (!companionApi()) return null;
  if (!status) return null;
  return <section className="companion-settings" aria-label={say('Companion settings')}>
    <h2>{say('Companion')}</h2>
    <p>{say('Nothing is lost if you step away.')}</p>
    {(status.form === 'pet' || status.form === 'younger-self') && <p>{status.name}</p>}
    {(status.needsChoice || status.form === 'later') && <p>{say('Who would you like beside you?')}</p>}
    <label className="setting-row">{say('Quiet companion')}<input type="checkbox" data-gesture checked={status.quiet} onChange={event => void companionCall('update', { quiet: event.target.checked })}/></label>
    <label className="setting-row">{say('Mute')}<input type="checkbox" data-gesture checked={status.muted} onChange={event => void companionCall('update', { muted: event.target.checked })}/></label>
    <label className="setting-row">{say(status.off ? 'Turn companion on' : 'Turn companion off')}<input type="checkbox" data-gesture checked={status.off} onChange={event => void companionCall('update', { off: event.target.checked })}/></label>
    {status.off && <p>{say('The companion stays off until you turn it on here.')}</p>}
    <BrainSettings language={language}/>
    <StuckSettings/>
    <CalmSettings/>
    <button type="button" className="button" data-gesture onClick={() => setEditing(value => !value)}>{say('Change companion')}</button>
    {editing && <CompanionEditor language={language} initial={status} layout="page" onDone={() => setEditing(false)}/>}
    <MemoryJar language={language} status={status}/>
  </section>;
}

export default function CompanionDock({
  language = 'en', app, focus, tasks, focusLocked = false, affectOpen = false, checkInOpen = false, roomQuiet = false, dnd = false,
  onOpenSettings,
}) {
  const say = label => companionCopy(language, label);
  const [status] = useCompanionStatus();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState('home');
  const [editing, setEditing] = useState(false);
  const [held, setHeld] = useState(false);
  const [bubble, setBubble] = useState('');
  const [pose, setPose] = useState('resting');
  const [kiosk, setKiosk] = useState(false);
  const [question, setQuestion] = useState(null);
  const blocked = focusLocked || affectOpen || checkInOpen || kiosk;
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const focusRef = useRef(null);
  const tasksRef = useRef(null);
  const appRef = useRef(app);
  const draftRef = useRef('');
  const draftCount = useRef(0);

  useEffect(() => {
    if (!status || (status.form !== 'pet' && status.form !== 'younger-self') || status.off) return undefined;
    let live = true;
    void companionCall('brainQuestion', { moment: 'start-of-day', language }).then(result => {
      if (live && result?.question) setQuestion(result.question);
    });
    return () => { live = false; };
  }, [status?.form, status?.off, language]);

  useEffect(() => {
    if (sessionStorage.getItem('stillvoice.companion.change') === '1') {
      sessionStorage.removeItem('stillvoice.companion.change');
      setEditing(true);
      setHeld(false);
    }
  }, []);

  useEffect(() => {
    const ask = globalThis.stillvoiceDesktop?.attendance;
    if (typeof ask !== 'function') return undefined;
    let live = true;
    const tick = () => {
      Promise.resolve(ask('status')).then(result => { if (live) setKiosk(Boolean(result?.kiosk)); }).catch(() => {});
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => { live = false; clearInterval(id); };
  }, []);

  useEffect(() => {
    if (!bubble) return undefined;
    const id = setTimeout(() => setBubble(''), 8000);
    return () => clearTimeout(id);
  }, [bubble]);

  function showLine(result, prompted = false) {
    if (!result?.speak || !result.line || blockedRef.current) return;
    if (!prompted && roomQuiet) return;
    setBubble(companionLine(language, result.form || status?.form, result.line, (result.growth || []).length));
    if (result.pose) setPose(result.pose);
  }

  async function moment(source, eventId) {
    if (blockedRef.current || !companionApi()) return;
    const result = await companionCall('moment', { source, eventId });
    showLine(result, false);
  }

  useEffect(() => {
    const previous = focusRef.current;
    focusRef.current = focus;
    if (!previous || !focus) return;
    if (previous.status !== 'running' && focus.status === 'running' && focus.phase === 'focus') {
      void moment('focus-start', 'focus-start:' + focus.started);
    }
    if (previous.status !== 'finished' && focus.status === 'finished' && focus.phase === 'focus' && focus.mode !== 'stopwatch') {
      const minutes = (focus.durationMs || 0) / 60000;
      setBubble(movementOffer(minutes, false) ? 'A short movement is here if you want it.' : 'A calm breath is here if you want it.');
      void moment('focus-done', 'focus-done:' + focus.completed);
      void globalThis.stillvoiceDesktop?.companionNudge?.({ dnd: dnd === true });
      void companionCall('brainQuestion', { moment: 'after-focus', language }).then(result => {
        if (result?.question) setQuestion(result.question);
      });
    }
  }, [focus]);

  useEffect(() => {
    const previous = tasksRef.current;
    tasksRef.current = tasks;
    if (!previous || !Array.isArray(tasks)) return;
    for (const task of tasks) {
      const before = previous.find(item => item.id === task.id);
      if (task.completed && before && !before.completed) void moment('task-done', 'task:' + task.id);
    }
  }, [tasks]);

  useEffect(() => {
    const previous = appRef.current;
    appRef.current = app;
    if (previous === 'stillvoice' && app && app !== 'stillvoice') void moment('break-finished', 'break:' + Date.now());
  }, [app]);

  useEffect(() => {
    function focusIn(event) {
      if (event.target?.getAttribute?.('aria-label') !== 'Draft') return;
      draftRef.current = event.target.value;
    }
    function focusOut(event) {
      if (event.target?.getAttribute?.('aria-label') !== 'Draft') return;
      const value = event.target.value;
      if (!value.trim() || value === draftRef.current) return;
      draftRef.current = value;
      draftCount.current += 1;
      void moment('draft-saved', 'draft:' + draftCount.current + ':' + value.length);
    }
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
    return () => {
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('focusout', focusOut);
    };
  }, []);

  if (!companionApi() || !status || blocked) return null;
  const chosen = status.form === 'pet' || status.form === 'younger-self';
  if (status.off || (!chosen && held && !editing)) return null;
  if (!chosen || editing) {
    return <aside className="companion-card" tabIndex={-1} data-workspace-control="" aria-label={say('Who would you like beside you?')}>
      <CompanionEditor language={language} initial={status} onDone={() => { setEditing(false); setHeld(false); }}
        onLater={status.needsChoice ? async () => { setHeld(true); await companionCall('choose', { form: 'later' }); setEditing(false); } : null}/>
      {editing && <button type="button" className="button" data-gesture onClick={() => setEditing(false)}>{say('Back')}</button>}
    </aside>;
  }

  const folded = status.quiet || roomQuiet;
  const figureLabel = status.name || say('Companion');
  async function hi() {
    const result = await companionCall('greet');
    showLine({ ...result, form: status.form }, true);
    setOpen(true);
  }

  return <aside className={'companion-dock' + (folded ? ' is-quiet' : '')} aria-label={say('Companion')}>
    {question && !open && <p className="companion-line" role="status">A question is waiting.</p>}
    {bubble && !folded && <p className="companion-line" role="status">{bubble}</p>}
    <button type="button" className={folded ? 'companion-dot' : 'companion-open'} data-gesture data-workspace-control
      aria-expanded={open} aria-label={folded ? say('Quiet companion') : figureLabel}
      onClick={() => setOpen(value => !value)}>
      {folded ? <span className="companion-dot-mark" aria-hidden="true"/> : <CompanionFigure species={status.species} youngerSelf={status.youngerSelf} palette={status.palette} pose={pose} growth={status.growth}/>}
    </button>
    {open && <div className="companion-panel" role="group" aria-label={say('Companion')}>
      {panel === 'home' && <div className="companion-choices">
        <button type="button" className="button" data-gesture onClick={() => void hi()}>{say('Say hi')}</button>
        <button type="button" className="button" data-gesture onClick={() => setPanel('memory')}>{say('Memory jar')}</button>
        <button type="button" className="button" data-gesture aria-pressed={status.quiet} onClick={() => void companionCall('update', { quiet: !status.quiet })}>{say('Quiet')}</button>
        <button type="button" className="button" data-gesture onClick={() => {
          void companionCall('goodnight').then(result => showLine({ ...result, form: status.form }, true));
          void companionCall('brainQuestion', { moment: 'end-of-day', language }).then(result => {
            if (result?.question) setQuestion(result.question);
          });
        }}>{say('Good night')}</button>
        <button type="button" className="button" data-gesture onClick={() => setQuestion({
          id: 'manual', moment: 'start-of-day', text: "What's one small thing you want to finish today?",
          quick: ['A small step', 'Not sure yet', 'I want a break'],
        })}>{say('Ask me a question')}</button>
        <button type="button" className="button" data-gesture onClick={() => stuckSelf()}>I'm stuck</button>
        <button type="button" className="button" data-gesture onClick={() => openTooMuch()}>Too much</button>
        <button type="button" className="button" data-gesture onClick={() => { setOpen(false); onOpenSettings?.(); }}>{say('Settings')}</button>
      </div>}
      {panel === 'memory' && <>
        <button type="button" className="button" data-gesture onClick={() => setPanel('home')}>{say('Back')}</button>
        <MemoryJar language={language} status={status}/>
      </>}
      {question && <QuestionCard language={language} question={question} appName="Companion" onClose={() => setQuestion(null)}/>}
    </div>}
  </aside>;
}
