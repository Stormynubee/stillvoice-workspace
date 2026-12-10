import { useEffect, useState } from 'react';
import { detectStuck, selfReport } from './detector.mjs';
import { emitStuck } from './events.mjs';

const KEY = 'stillvoice.stuck.v1';
const SIGNALS = [
  ['s1', 'Pausing while writing'],
  ['s2', 'Deleting much more than adding'],
  ['s3', 'Cancelled selections or slow tracking'],
  ['s4', 'Switching apps without progress'],
  ['s5', 'Staying on the same page'],
  ['s6', 'Opening the same task again'],
];
const NEVER = [
  'the letters or words you type',
  'file names',
  'page text',
  'camera pictures',
  'face landmarks',
  'sound',
  'Affect Check',
  'a private check-in',
];

function emptyCounts() {
  return Object.fromEntries(['s1', 's2', 's3', 's4', 's5', 's6', 's7'].map(id => [id, { offered: 0, accepted: 0, dismissed: 0 }]));
}

function todayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function readStuck() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '');
    const day = todayKey();
    const fresh = saved.day !== day;
    return {
      enabled: saved.enabled === true,
      consented: saved.consented === true,
      sensitivity: saved.sensitivity === 'balanced' || saved.sensitivity === 'off' ? saved.sensitivity : 'gentle',
      signals: { s1: true, s2: true, s3: true, s4: true, s5: true, s6: true, ...(saved.signals || {}) },
      counts: saved.counts || emptyCounts(),
      backoff: fresh ? {} : (saved.backoff || {}),
      stopped: fresh ? {} : (saved.stopped || {}),
      offersToday: fresh ? 0 : (saved.offersToday || 0),
      lastOfferAt: fresh ? 0 : (saved.lastOfferAt || 0),
      notNowUntil: fresh ? 0 : (saved.notNowUntil || 0),
      day,
    };
  } catch {
    return {
      enabled: false, consented: false, sensitivity: 'gentle',
      signals: { s1: true, s2: true, s3: true, s4: true, s5: true, s6: true },
      counts: emptyCounts(), backoff: {}, stopped: {}, offersToday: 0, lastOfferAt: 0, notNowUntil: 0, day: todayKey(),
    };
  }
}

function writeStuck(next) {
  localStorage.setItem(KEY, JSON.stringify(next));
  if (next.include) localStorage.setItem('stillvoice.stuck.include', '1');
  localStorage.setItem('stillvoice.stuck.counts', JSON.stringify(next.counts || {}));
  dispatchEvent(new Event('stillvoice:stuck-settings'));
}

export function StuckSettings() {
  const [settings, setSettings] = useState(readStuck);
  const [card, setCard] = useState(false);
  const [include, setInclude] = useState(() => localStorage.getItem('stillvoice.stuck.include') === '1');
  useEffect(() => {
    const sync = () => setSettings(readStuck());
    addEventListener('stillvoice:stuck-settings', sync);
    return () => removeEventListener('stillvoice:stuck-settings', sync);
  }, []);
  function save(next) {
    writeStuck({ ...next, include });
    setSettings(next);
  }
  return <div className="stuck-settings">
    <label className="setting-row">Notice when I might be stuck
      <input type="checkbox" data-gesture checked={settings.enabled} onChange={event => {
        if (event.target.checked && !settings.consented) { setCard(true); return; }
        save({ ...settings, enabled: event.target.checked });
      }}/>
    </label>
    {card && <section className="stuck-consent" aria-label="What noticing looks at">
      <h3>What this can notice</h3>
      <ul>{SIGNALS.map(([id, label]) => <li key={id}>{label}</li>)}
        <li>You asking, with the button, “I’m stuck”, “Help me”, a long press, or Ctrl+Shift+H</li></ul>
      <h3>What this never looks at</h3>
      <ul>{NEVER.map(item => <li key={item}>{item}</li>)}</ul>
      <p>Noticing stays inside StillVoice. It stays quiet in Attendance, Affect Check, a private check-in, Reset Room, Focus Lock, a running terminal command, Quiet View, and Do not disturb.</p>
      <button type="button" className="button primary" data-gesture onClick={() => { setCard(false); save({ ...settings, enabled: true, consented: true }); }}>Turn noticing on</button>
      <button type="button" className="button" data-gesture onClick={() => setCard(false)}>Leave it off</button>
    </section>}
    <label className="setting-row">Sensitivity
      <select aria-label="Stuck sensitivity" value={settings.sensitivity} onChange={event => save({ ...settings, sensitivity: event.target.value })}>
        <option value="gentle">Gentle</option>
        <option value="balanced">Balanced</option>
        <option value="off">Off for unprompted offers</option>
      </select>
    </label>
    {SIGNALS.map(([id, label]) => <label className="setting-row" key={id}>{label}
      <input type="checkbox" data-gesture checked={settings.signals[id] !== false} onChange={event => save({ ...settings, signals: { ...settings.signals, [id]: event.target.checked } })}/>
    </label>)}
    <label className="setting-row">Include stuck counts in a workspace backup
      <input type="checkbox" data-gesture checked={include} onChange={event => {
        setInclude(event.target.checked);
        localStorage.setItem('stillvoice.stuck.include', event.target.checked ? '1' : '0');
      }}/>
    </label>
    <p>Counts stay on this PC. A backup leaves them out unless that box is ticked.</p>
    <ul>{Object.entries(settings.counts).map(([id, row]) => <li key={id}>{id}: offered {row.offered || 0}, accepted {row.accepted || 0}, dismissed {row.dismissed || 0}</li>)}</ul>
    <button type="button" className="button" data-gesture onClick={() => save({ ...settings, counts: emptyCounts() })}>Clear stuck counts</button>
  </div>;
}

function optionsFor(signal, app, tasks, blinkReady) {
  const write = signal === 's1' || signal === 's2' || (signal === 's7' && app === 'write');
  const friction = signal === 's3' || signal === 's7';
  const bounce = signal === 's4' || signal === 's6';
  const reading = signal === 's5';
  const items = [];
  if (write) items.push(['starter', 'Give me a starter sentence'], ['smaller', 'Make this smaller'], ['read', 'Read my last paragraph aloud'], ['groups', 'Switch to Large groups keyboard']);
  if (friction) items.push(['dwell', 'Make dwell slower'], ['recenter', 'Recenter pointer'], ['scan', 'Switch to Switch scan']);
  if (friction || bounce) items.push(['snap-two', 'Snap my two apps side by side'], ['close-extras', 'Close the extras?']);
  if (friction && blinkReady) items.push(['blink', 'Turn on blink confirm']);
  if (bounce) items.push(['pick', 'Pick just one thing'], ['focus10', 'Start a 10-minute focus']);
  if (reading) items.push(['aloud', 'Read this page aloud'], ['question', 'Save this as a question for later']);
  if (signal === 's7' && !bounce) items.push(['focus10', 'Start a 10-minute focus']);
  return items.slice(0, 5);
}

export default function StuckHelp({
  app = 'study', focus = null, tasks = [], focusLocked = false, affectOpen = false, checkInOpen = false,
  kiosk = false, roomQuiet = false, terminalBusy = false, paused = false, onAction,
}) {
  const [settings, setSettings] = useState(readStuck);
  const [events, setEvents] = useState([]);
  const [offer, setOffer] = useState(null);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState(null);
  const [why, setWhy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [picked, setPicked] = useState(false);
  const [question, setQuestion] = useState('');
  const [paragraph, setParagraph] = useState('');
  const [include, setInclude] = useState(false);
  const [blinkReady, setBlinkReady] = useState(false);
  const [liveKiosk, setLiveKiosk] = useState(kiosk);
  const [commandBusy, setCommandBusy] = useState(terminalBusy);
  const hardBlock = app === 'attendance' || app === 'reset' || affectOpen || checkInOpen || liveKiosk || roomQuiet || commandBusy;
  const unpromptedBlock = hardBlock || focusLocked || paused;

  useEffect(() => {
    const sync = () => setSettings(readStuck());
    addEventListener('stillvoice:stuck-settings', sync);
    return () => removeEventListener('stillvoice:stuck-settings', sync);
  }, []);

  useEffect(() => {
    function onEvent(event) {
      const detail = event.detail;
      if (!detail) return;
      setEvents(previous => [...previous, detail].filter(item => Date.now() - item.t <= 600_000).slice(-200));
    }
    function onSelf() {
      if (app === 'attendance' || app === 'reset' || affectOpen || checkInOpen || liveKiosk || roomQuiet || commandBusy) return;
      setOffer(selfReport());
      setOpen(true);
    }
    addEventListener('stillvoice:stuck-event', onEvent);
    addEventListener('stillvoice:stuck-self', onSelf);
    return () => {
      removeEventListener('stillvoice:stuck-event', onEvent);
      removeEventListener('stillvoice:stuck-self', onSelf);
    };
  }, [app, affectOpen, checkInOpen, liveKiosk, roomQuiet, commandBusy]);

  useEffect(() => {
    const timer = setInterval(() => {
      globalThis.stillvoiceDesktop?.attendance?.('status')?.then(value => setLiveKiosk(value?.kiosk === true)).catch(() => {});
    }, 3000);
    function busy(event) { setCommandBusy(event.detail === true); }
    addEventListener('stillvoice:terminal-busy', busy);
    return () => { clearInterval(timer); removeEventListener('stillvoice:terminal-busy', busy); };
  }, []);

  useEffect(() => {
    let away = 0;
    function mark() { away = Date.now(); }
    function back() {
      if (away && Date.now() - away > 60_000) emitStuck('reset', app);
      away = 0;
    }
    function hidden() {
      if (document.hidden) mark();
      else back();
    }
    const stop = globalThis.stillvoiceDesktop?.onScreenLock?.(() => emitStuck('reset', app));
    addEventListener('blur', mark);
    addEventListener('focus', back);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      stop?.();
      removeEventListener('blur', mark);
      removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [app]);

  useEffect(() => {
    if (focus?.phase === 'break' || app === 'stillvoice') emitStuck('reset', app);
  }, [focus?.phase, app]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!settings.enabled || unpromptedBlock || open || offer) return;
      const remaining = focus?.status === 'running' && focus.deadline ? Math.max(0, focus.deadline - Date.now()) : null;
      const found = detectStuck(events, {
        enabled: true,
        sensitivity: settings.sensitivity,
        now: Date.now(),
        app,
        blocked: unpromptedBlock,
        signals: settings.signals,
        backoff: settings.backoff,
        stopped: settings.stopped,
        offersToday: settings.offersToday,
        lastOfferAt: settings.lastOfferAt,
        notNowUntil: settings.notNowUntil,
        focusRunning: focus?.status === 'running',
        focusRemainingMs: remaining,
      });
      if (!found) return;
      const next = {
        ...settings,
        offersToday: settings.offersToday + 1,
        lastOfferAt: Date.now(),
        counts: {
          ...settings.counts,
          [found.signal]: { ...(settings.counts[found.signal] || {}), offered: (settings.counts[found.signal]?.offered || 0) + 1 },
        },
      };
      writeStuck(next);
      setSettings(next);
      setNotice('');
      setWhy(false);
      setOffer(found);
    }, 1000);
    return () => clearInterval(timer);
  }, [settings, events, app, unpromptedBlock, open, offer, focus]);

  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(timer);
  }, [undo]);

  if (hardBlock && !open) return null;

  function bump(kind) {
    if (!offer) return;
    const row = settings.counts[offer.signal] || { offered: 0, accepted: 0, dismissed: 0 };
    const counts = { ...settings.counts, [offer.signal]: { ...row, [kind]: (row[kind] || 0) + 1 } };
    let backoff = settings.backoff;
    let stopped = settings.stopped;
    let notNowUntil = settings.notNowUntil;
    if (kind === 'dismissed') {
      backoff = { ...backoff, [offer.signal]: (backoff[offer.signal] || 1) * 2 };
      notNowUntil = Date.now() + 5 * 60_000;
    }
    if (kind === 'accepted') backoff = { ...backoff, [offer.signal]: 1 };
    const next = { ...settings, counts, backoff, stopped, notNowUntil };
    writeStuck(next);
    setSettings(next);
  }

  async function run(id) {
    if (id === 'not-now') {
      bump('dismissed');
      setNotice('Waiting longer before this notice today.');
      setOpen(false);
      setOffer(null);
      return;
    }
    if (id === 'stop-today') {
      const next = { ...settings, stopped: { ...settings.stopped, [offer.signal]: true } };
      writeStuck(next);
      setSettings(next);
      setNotice('This notice is off until midnight.');
      setOpen(false);
      setOffer(null);
      return;
    }
    if (id === 'snap-two' || id === 'close-extras') {
      dispatchEvent(new Event('stillvoice:pc-open'));
      setNotice(id === 'close-extras' ? 'Closing a window always asks first.' : 'Snapping asks before it moves anything.');
      return;
    }
    if (id === 'pause') {
      bump('accepted');
      onAction?.('pause');
      setNotice('A 2-minute pause is open.');
      return;
    }
    if (id === 'ask') {
      const selected = String(globalThis.getSelection?.() || '').slice(0, 400);
      setParagraph(selected);
      setInclude(false);
      setQuestion('');
      setPreview({ message: '', app: 'companion' });
      return;
    }
    if (id === 'pick') { setPicked(true); return; }
    if (id === 'question') {
      const selected = String(globalThis.getSelection?.() || '').slice(0, 240);
      setPreview({ kind: 'note', text: selected || 'A question to come back to' });
      return;
    }
    const result = await onAction?.(id, { tasks });
    bump('accepted');
    setNotice(result?.notice || 'Done.');
    if (result?.undo) setUndo(() => result.undo);
  }

  const actions = offer ? optionsFor(offer.signal, app, tasks, blinkReady || document.documentElement.dataset.blinkReady === '1') : [];
  return <>
    {offer && !open && !unpromptedBlock && <button type="button" className="stuck-glow" tabIndex={-1} aria-label="A hand is here"
      onClick={() => setOpen(true)}/>}
    {open && offer && <section className="stuck-ladder" role="dialog" aria-label="Want a hand?">
      <h2>Want a hand?</h2>
      <div className="actions">
        {actions.map(([id, label]) => <button type="button" className="button" key={id} onClick={() => void run(id)}>{label}</button>)}
        <button type="button" className="button" onClick={() => void run('pause')}>Take a 2-minute pause</button>
        <button type="button" className="button" onClick={() => dispatchEvent(new Event('stillvoice:too-much'))}>Too much</button>
        <button type="button" className="button" onClick={() => void run('ask')}>Ask my companion</button>
        <button type="button" className="button" onClick={() => void run('not-now')}>Not now</button>
        <button type="button" className="button" onClick={() => void run('stop-today')}>Stop noticing this today</button>
      </div>
      {picked && <ul>{(tasks || []).filter(task => !task.completed).slice(0, 3).map(task => <li key={task.id}>
        <button type="button" className="button" onClick={() => { setPicked(false); bump('accepted'); onAction?.('task', { id: task.id }); }}>{task.title}</button>
      </li>)}</ul>}
      {preview?.kind === 'note' && <div>
        <p>This note will be saved: {preview.text}</p>
        <button type="button" className="button" onClick={() => { onAction?.('note', { text: preview.text }); setPreview(null); bump('accepted'); setNotice('Saved as a study note.'); }}>Save the note</button>
      </div>}
      {preview && !preview.kind && <form onSubmit={event => {
        event.preventDefault();
        const payload = { message: include && paragraph ? question + '\n\n' + paragraph : question, app: 'companion' };
        setPreview(payload);
        onAction?.('ask', payload);
        bump('accepted');
        setNotice('Sent only what was shown.');
      }}>
        <label>Your question<textarea value={question} onChange={event => {
          const message = include && paragraph ? event.target.value + '\n\n' + paragraph : event.target.value;
          setQuestion(event.target.value);
          setPreview({ message, app: 'companion' });
        }}/></label>
        <label className="setting-row">Include this paragraph
          <input type="checkbox" checked={include} onChange={event => {
            setInclude(event.target.checked);
            setPreview({ message: event.target.checked && paragraph ? question + '\n\n' + paragraph : question, app: 'companion' });
          }}/>
        </label>
        {include && paragraph && <p>{paragraph}</p>}
        <pre className="stuck-preview">{JSON.stringify(preview)}</pre>
        <button type="submit" className="button">Send this</button>
      </form>}
      <button type="button" className="stuck-why" onClick={() => setWhy(true)}>Why did you show up?</button>
      {why && <p>{offer.why}</p>}
      {notice && <p role="status">{notice}</p>}
      {undo && <button type="button" className="button" onClick={() => { undo(); setUndo(null); setNotice('Undone.'); }}>Undo</button>}
      <button type="button" className="button" onClick={() => { setOpen(false); setOffer(null); }}>Close</button>
    </section>}
    {notice && !open && <p className="stuck-note" role="status">{notice}</p>}
  </>;
}

export function stuckSelf() {
  dispatchEvent(new Event('stillvoice:stuck-self'));
}
