import { useState } from 'react';
import { calmSession } from '../breath/patterns.mjs';
import { MOVEMENT } from '../calm/session.mjs';
import { phoneCompanionView, queueOffline } from '../chat/commands.mjs';
import '../companion.css';

const BREATHS = ['cyclic-sigh', 'extended-exhale', 'box', 'lake', 'four-seven-eight'];

export default function PhoneCompanion({ status = null, reduced = false }) {
  const view = phoneCompanionView(status);
  const [panel, setPanel] = useState('home');
  const [notice, setNotice] = useState('');
  const pattern = panel.startsWith('breath:') ? calmSession(panel.slice(7), { minutes: 1 }) : null;
  const move = MOVEMENT.find(item => item.id === panel);

  function quiet() {
    const queued = queueOffline({ op: 'low-stim' }, Date.now(), Date.now());
    setNotice(queued.expired ? 'That waited too long.' : 'Quiet my PC is queued. Undo is on the PC.');
  }

  return <main className="phone-companion" aria-label="Companion">
    <h1>{view.name}</h1>
    <p>{reduced ? 'Still beside you.' : 'Hello. I am here.'}</p>
    <div className="actions">
      {BREATHS.map(id => <button type="button" className="button" key={id} onClick={() => setPanel('breath:' + id)}>{id}</button>)}
      <button type="button" className="button" onClick={() => setPanel('hands')}>Movement</button>
      <button type="button" className="button" onClick={() => setPanel('toomuch')}>Too much</button>
      <button type="button" className="button" onClick={() => setNotice('Study choices: 3. Titles stay off.')}>I'm stuck</button>
      <button type="button" className="button" onClick={quiet}>Quiet my PC too</button>
    </div>
    {pattern && <p>{pattern.phases[0].cue}</p>}
    {move && <p>{move.steps[0]} {move.note || ''}</p>}
    {panel === 'toomuch' && <p>Find one thing you can see. Find one sound.</p>}
    <p>Energise breathing is only on the PC, sitting down.</p>
    {notice && <p role="status">{notice}</p>}
  </main>;
}
