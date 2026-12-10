import { useEffect, useState } from 'react';
import { calmSession, phaseAt, powerAllowed, powerSession, stopToCalm, tickHold } from '../breath/patterns.mjs';
import { CHIPS, MOVEMENT, chooseChip, groundingScript } from './session.mjs';

const SAFETY = 'Sit or lie down. Never in or near water, in a bath, driving, standing, or doing anything where fainting could hurt you. Tingling or light-headedness can happen; stop if you feel unwell. Skip this if you have epilepsy, heart or blood-pressure problems, are pregnant, or have been told to avoid breath-holding. Ask a trusted adult if unsure.';

function ageBand() {
  return localStorage.getItem('stillvoice.calm.age') || '13-17';
}

export function CalmSettings() {
  const [age, setAge] = useState(ageBand);
  const [phrase, setPhrase] = useState('');
  const [note, setNote] = useState('');
  return <div className="calm-settings">
    <h3>Age band</h3>
    <label className="setting-row">How old are you?
      <select aria-label="Age band" value={age} onChange={event => {
        localStorage.setItem('stillvoice.calm.age', event.target.value);
        setAge(event.target.value);
      }}>
        <option value="13-17">13–17</option>
        <option value="18-plus">18 or older</option>
      </select>
    </label>
    <p>This stays on this PC. It is not sent anywhere.</p>
    <label>Grown-up unlock<input type="password" autoComplete="new-password" value={phrase} onChange={event => setPhrase(event.target.value)}/></label>
    <button type="button" className="button" data-gesture onClick={() => {
      void globalThis.stillvoiceDesktop?.companion?.('grownupSet', { passphrase: phrase }).then(result => {
        setPhrase('');
        setNote(result?.ok ? 'Unlock saved.' : 'Use 8 or more characters.');
      });
    }}>Save grown-up unlock</button>
    {note && <p role="status">{note}</p>}
    <button type="button" className="button" data-gesture onClick={() => dispatchEvent(new CustomEvent('stillvoice:calm-open', { detail: 'safety' }))}>Energise</button>
  </div>;
}

export default function CalmKit({
  open, view, lowStim = false, reduced = false, focusLocked = false, volume = 0.5, onClose, onLowStim, onLeave, onOpen,
}) {
  const [chip, setChip] = useState(null);
  const [pattern, setPattern] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [tone, setTone] = useState(false);
  const [seated, setSeated] = useState(false);
  const [dry, setDry] = useState(false);
  const [holdMs, setHoldMs] = useState(0);
  const [round, setRound] = useState(0);
  const [step, setStep] = useState(0);
  const [routine, setRoutine] = useState(null);
  const [stopped, setStopped] = useState(false);
  const [age, setAge] = useState(ageBand);
  const [unlocked, setUnlocked] = useState(() => sessionStorage.getItem('stillvoice.grownup') === '1');
  const [phrase, setPhrase] = useState('');

  useEffect(() => {
    if (view === 'power') setStopped(false);
    if (view === 'safety') setAge(ageBand());
  }, [view]);

  useEffect(() => {
    if (view === 'breath' && !pattern) {
      setPattern(calmSession('cyclic-sigh', { minutes: 2 }));
      setElapsed(0);
    }
  }, [view, pattern]);

  useEffect(() => {
    if (view !== 'breath' || !pattern) return undefined;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - started), 200);
    return () => clearInterval(timer);
  }, [view, pattern]);

  useEffect(() => {
    if (!tone || reduced || !pattern) return undefined;
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = 0;
    const osc = context.createOscillator();
    osc.frequency.value = 220;
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start();
    const begun = Date.now();
    const timer = setInterval(() => {
      const target = Math.min(0.6, volume) * Math.min(1, (Date.now() - begun) / 1000) * 0.15;
      gain.gain.setTargetAtTime(target, context.currentTime, 0.05);
    }, 200);
    return () => { clearInterval(timer); osc.stop(); void context.close(); };
  }, [tone, reduced, pattern, volume]);

  useEffect(() => {
    function stop(event) {
      if (view !== 'power') return;
      if (event.type === 'stillvoice:calm-stop' || event.key === 'Escape' || event.key === ' ') {
        event.preventDefault?.();
        setStopped(true);
        setPattern(stopToCalm());
      }
    }
    addEventListener('keydown', stop);
    addEventListener('stillvoice:calm-stop', stop);
    return () => {
      removeEventListener('keydown', stop);
      removeEventListener('stillvoice:calm-stop', stop);
    };
  }, [view]);

  if (!open) return null;
  const mediaReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stillPicture = reduced || mediaReduced;
  const phase = pattern ? phaseAt(pattern, elapsed) : null;
  const suggestion = chip ? chooseChip(chip).suggestion : null;
  const gate = powerAllowed({ seated, awayFromWater: dry, ageBand: age, unlocked, focusLocked, lowStim });

  function startCalm(id, minutes = 2) {
    setStopped(false);
    setPattern(calmSession(id, { minutes, dropHolds: false }));
    setElapsed(0);
    onOpen?.('breath');
  }

  return <section className={'calm-kit' + (lowStim ? ' is-low' : '')} role="dialog" aria-label={view === 'safety' || view === 'power' ? 'Energise breathing' : 'Too much'}>
    {view === 'too-much' && <>
      <h2>Too much</h2>
      <p>Low-stim is on. Your work is still here.</p>
      <h3>What feels like too much?</h3>
      <div className="actions">{CHIPS.map(([id, label]) => <button type="button" className="button" key={id} onClick={() => setChip(id)}>{label}</button>)}</div>
      {suggestion && <div className="actions">
        {suggestion === 'cyclic-sigh' && <button type="button" className="button" onClick={() => startCalm('cyclic-sigh', 2)}>A calm breath</button>}
        {suggestion === 'grounding' && <button type="button" className="button" onClick={() => onOpen?.('grounding')}>Notice 5 things</button>}
        {suggestion === 'lake' && <button type="button" className="button" onClick={() => onOpen?.('lake')}>Just sit with the lake</button>}
        {suggestion === 'hands' && <button type="button" className="button" onClick={() => { setRoutine(MOVEMENT[2]); setStep(0); onOpen?.('movement'); }}>Hand and body reset</button>}
        <button type="button" className="button" onClick={() => onOpen?.('line')}>Play a human-recorded calm line</button>
        <button type="button" className="button" onClick={() => setChip(null)}>Back</button>
      </div>}
      <button type="button" className="button" onClick={onLeave}>Leave low-stim</button>
    </>}
    {view === 'breath' && pattern && <>
      <h2>{pattern.id === 'cyclic-sigh' ? 'Cyclic sigh' : 'Calm breath'}</h2>
      {pattern.evidence === 'traditional; weaker evidence' && <p>Traditional; weaker evidence.</p>}
      {stillPicture || stopped ? <p className="calm-count" role="status">{phase ? phase.cue : 'Done'} {phase ? Math.ceil((phase.ms - phase.intoMs) / 1000) : 0}</p>
        : <div className="calm-pacer" aria-hidden="true"/>}
      <p className="calm-caption">{phase?.cue || 'Breathe in your own time'}</p>
      <label className="setting-row">Soft tone<input type="checkbox" checked={tone} onChange={event => setTone(event.target.checked)}/></label>
      <button type="button" className="button" onClick={() => setPattern(calmSession('box', { minutes: 1, dropHolds: true }))}>Drop the holds</button>
      <button type="button" className="button" onClick={() => onOpen?.('too-much')}>Back</button>
    </>}
    {view === 'grounding' && <>
      <h2>Notice 5 things</h2>
      {groundingScript().lines.map(line => <p key={line}>{line}</p>)}
      <button type="button" className="button" onClick={() => onOpen?.('too-much')}>Back</button>
    </>}
    {view === 'lake' && <>
      <h2>Just sit with the lake</h2>
      <img className="quiet-image" src="/landscape.png" alt="A still lake reflecting soft light behind a low ridge"/>
      <button type="button" className="button" onClick={() => onOpen?.('too-much')}>Back</button>
    </>}
    {view === 'movement' && routine && <>
      <h2>{routine.title}</h2>
      {routine.note && <p>{routine.note}</p>}
      <p>{routine.steps[step]}</p>
      <div className="actions">
        <button type="button" className="button" onClick={() => setStep(value => Math.min(routine.steps.length - 1, value + 1))}>Next</button>
        <button type="button" className="button" onClick={() => onOpen?.('too-much')}>Skip</button>
      </div>
    </>}
    {view === 'line' && <>
      <h2>A calm line</h2>
      <p className="calm-caption">Breathe out slowly. You can stay right here.</p>
      <p>Recorded lines play when a speaker credit is on this PC. Otherwise this text stays on screen.</p>
      <button type="button" className="button" onClick={() => onOpen?.('too-much')}>Back</button>
    </>}
    {view === 'safety' && <>
      <h2>Before this breathing</h2>
      <p>{SAFETY}</p>
      {age !== '18-plus' && !unlocked && <>
        <p>This stays locked until a grown-up unlocks it.</p>
        <label>Grown-up passphrase<input type="password" value={phrase} onChange={event => setPhrase(event.target.value)}/></label>
        <button type="button" className="button" onClick={() => {
          void globalThis.stillvoiceDesktop?.companion?.('grownupCheck', { passphrase: phrase }).then(result => {
            setPhrase('');
            if (result?.ok) { sessionStorage.setItem('stillvoice.grownup', '1'); setUnlocked(true); }
          });
        }}>Grown-up unlock</button>
      </>}
      {(age === '18-plus' || unlocked) && !focusLocked && !lowStim && <>
        <label className="setting-row">I am sitting or lying down<input type="checkbox" checked={seated} onChange={event => setSeated(event.target.checked)}/></label>
        <label className="setting-row">I am not in or near water<input type="checkbox" checked={dry} onChange={event => setDry(event.target.checked)}/></label>
        <button type="button" className="button" disabled={!gate.ok} onClick={() => { setRound(1); setHoldMs(0); onOpen?.('power'); }}>Begin</button>
      </>}
      <button type="button" className="button" onClick={onClose}>Back</button>
    </>}
    {view === 'power' && <>
      <h2>Power breathing</h2>
      <button type="button" className="button calm-stop" onClick={() => { setStopped(true); setPattern(stopToCalm()); }}>Stop</button>
      {stopped ? <p role="status">{stopToCalm().cue}</p> : <>
        <p>Round {round} of 3. Up to 30 breaths. The hold ends by itself at 60 seconds.</p>
        <p role="status">{tickHold(holdMs).ended ? tickHold(holdMs).cue : 'Hold only if you want to.'}</p>
        <button type="button" className="button" onClick={() => setHoldMs(value => value + 1000)}>A second passed</button>
      </>}
      <p>A recovery breath follows each round, then one quiet minute.</p>
      <button type="button" className="button" onClick={onClose}>Back</button>
    </>}
    {lowStim && view !== 'too-much' && <button type="button" className="button" onClick={onLeave}>Leave low-stim</button>}
  </section>;
}

export function openTooMuch() {
  dispatchEvent(new Event('stillvoice:too-much'));
}
