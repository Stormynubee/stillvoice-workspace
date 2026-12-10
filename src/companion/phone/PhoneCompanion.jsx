import { useEffect, useState } from 'react';
import CompanionFigure from '../Figure.jsx';
import { MOVEMENT } from '../calm/session.mjs';
import { phoneCompanionView, queueOffline } from '../chat/commands.mjs';
import { pairRequest } from '../../connect/protocol.mjs';
import '../companion.css';

const GREETING = {
  en: 'Hello. I am here.',
  hi: 'नमस्ते. मैं यहीं हूँ.',
  or: 'ନମସ୍କାର. ମୁଁ ଏଠାରେ ଅଛି.',
};
const BREATHS = [
  ['cyclic-sigh', 'Cyclic sigh'],
  ['extended-exhale', 'Extended exhale'],
  ['box', 'Box'],
  ['lake', 'Lake'],
  ['four-seven-eight', '4-7-8'],
];

export default function PhoneCompanion({ status = null, reduced = false, showTitles = false, taskCount = 0 }) {
  const [live, setLive] = useState(status);
  const [panel, setPanel] = useState('home');
  const [notice, setNotice] = useState('');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [connected, setConnected] = useState(false);
  const [queued, setQueued] = useState(null);
  const view = phoneCompanionView(live);
  const move = MOVEMENT.find(item => item.id === panel);
  const motion = reduced || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = '/companion.webmanifest';
    document.head.appendChild(link);
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/companion-sw.js');
    return () => link.remove();
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let stopped = false;
    let timer;
    async function sync() {
      try {
        const update = await pairRequest('phone/sync', {}, token);
        if (stopped) return;
        setConnected(update.status === 'connected');
        const state = await fetch('/phone/companion/state', { headers: { Authorization: 'Bearer ' + token } });
        if (state.ok) setLive(await state.json());
        if (!navigator.onLine) return;
        if (queued && !queueOffline(queued.item, Date.now(), queued.at).expired) {
          await sendStudy(queued.item);
          setQueued(null);
          setNotice('Sent. Undo is on this page and on the PC.');
        } else if (queued) {
          setQueued(null);
          setNotice('That waited too long.');
        }
      } catch {
        if (!stopped) setConnected(false);
      } finally {
        if (!stopped) timer = setTimeout(sync, 1500);
      }
    }
    void sync();
    return () => { stopped = true; clearTimeout(timer); };
  }, [token, queued]);

  async function join(event) {
    event.preventDefault();
    const permission = await pairRequest('phone/join', { deviceName: 'Phone', code });
    setToken(permission.phoneToken);
    setCode('');
  }

  async function sendStudy(action) {
    const id = 'phone-' + Date.now().toString(36);
    await pairRequest('phone/command', { id, action: 'study', payload: { v: 1, type: 'propose', action } }, token);
  }

  async function quiet(on) {
    const item = { kind: 'low-stim', on };
    if (!connected || !navigator.onLine) {
      const held = queueOffline(item, Date.now(), Date.now());
      setQueued(held.expired ? null : { item, at: Date.now() });
      setNotice(held.expired ? 'That waited too long.' : 'Will send when connected');
      return;
    }
    await sendStudy(item);
    setNotice(on ? 'Low-stim is on. Undo is here.' : 'Low-stim is off.');
  }

  return <main className="phone-companion" lang={view.language} aria-label="Companion">
    <CompanionFigure species={view.species || 'lamp-moth'} youngerSelf={view.form === 'younger-self' ? view.youngerSelf : null}
      palette={view.palette} growth={view.growth} pose={motion ? 'resting' : 'listening'} label={view.name}/>
    <h1>{view.name}</h1>
    <p>{motion ? 'Still beside you.' : (GREETING[view.language] || GREETING.en)}</p>
    {!token && <form onSubmit={join}>
      <label>Pairing code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)}/></label>
      <button type="submit" className="button">Pair</button>
    </form>}
    <div className="actions">
      {BREATHS.map(([id, label]) => <button type="button" className="button" key={id} onClick={() => setPanel(id)}>{label}</button>)}
      <button type="button" className="button" onClick={() => setPanel('hands')}>Movement</button>
      <button type="button" className="button" onClick={() => setPanel('toomuch')}>Too much</button>
      <button type="button" className="button" onClick={() => setNotice(showTitles ? 'Titles are on for this phone.' : `Study choices: ${taskCount}. Titles stay off.`)}>I'm stuck</button>
      <button type="button" className="button" onClick={() => void quiet(true)}>Quiet my PC too</button>
      <button type="button" className="button" onClick={() => void quiet(false)}>Undo</button>
    </div>
    {BREATHS.some(([id]) => id === panel) && <p className="calm-caption">{panel}</p>}
    {move && <p>{move.steps?.[0]} {move.note || ''}</p>}
    {panel === 'toomuch' && <p>Find one thing you can see. Find one sound.</p>}
    <p>Energise breathing is only on the PC, sitting down.</p>
    {notice && <p role="status">{notice}</p>}
  </main>;
}
