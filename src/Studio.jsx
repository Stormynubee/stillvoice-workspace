import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Compass, ExternalLink, Flower2, Keyboard, LockKeyhole, RotateCcw, ScanFace, Search, Square } from 'lucide-react';
import { version } from '../package.json';
import { apps } from './core/workspace.mjs';
import { sessionModes, webDestination } from './core/studio.mjs';
import { MoodIcon } from './PaperIcons.jsx';
import './studio.css';

export const directions = [
  { id: 'left', name: 'Open Start', icon: ArrowLeft },
  { id: 'right', name: 'Open Quill', icon: ArrowRight },
  { id: 'up', name: 'Scroll up', icon: ArrowUp },
  { id: 'down', name: 'Scroll down', icon: ArrowDown },
];

export function DirectionPad({ media, command, practice, t }) {
  if (!media.air) return null;
  return <section className="direction-pad" aria-label={t('Directional shortcuts')}>
    <div><strong>{t('Directional shortcuts')}</strong>
      <small>{t(practice ? 'Practice mode' : 'Center, pause, then hold a direction')}</small></div>
    <div className="direction-actions">{directions.map(({ id, name, icon: Icon }) => <button className="button" key={id}
      aria-label={t(name)} title={t(name)} onClick={() => command(id)}><Icon size={18}/></button>)}
      <button className="button" onClick={() => media.setAir(false)}>{t('End')}</button></div>
  </section>;
}

const grounding = [
  ['Find a steady position', 'Rest your hands and let your feet or back meet something supportive. Breathe normally.'],
  ['Notice what you can see', 'Pick one nearby object. Notice its color, shape, and where the light falls.'],
  ['Notice what you can hear', 'Find one sound nearby and one farther away. A quiet room is fine too.'],
  ['Notice one physical sensation', 'Notice the chair beneath you or the texture of your clothes. Pick a sensation that feels comfortable.'],
  ['Choose one small next step', 'Try a sip of water, a short pause, or one sentence in your draft. Choose what works for you.'],
];

const resources = [
  ['WHO stress guide', 'https://www.who.int/publications/i/item/9789240003927'],
  ['NHS breathing exercises', 'https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/'],
  ['Wikipedia', 'https://en.wikipedia.org/'],
];

function Modes({ mode, applyMode, locked, toggleLock, t }) {
  return <div className="studio-content">
    <div className="studio-hero"><Compass size={25}/><h1>{t('Modes')}</h1><p>{t('Choose the workspace that fits this moment.')}</p></div>
    <div className="studio-grid" role="group" aria-label={t('Session mode')}>
      {sessionModes.map(item => <button className="studio-card" key={item.id} data-tone={item.id} data-gesture
        aria-pressed={mode === item.id} onClick={() => applyMode(item)}>
        <MoodIcon id={item.id}/><strong>{t(item.name)}</strong><small>{t(item.detail)}</small><span>{t(item.action)} <ChevronRight size={16}/></span>
      </button>)}
    </div>
    <button className="button" data-gesture onClick={toggleLock}><LockKeyhole size={17}/>{t(locked ? 'Exit Focus Lock' : 'Enter Focus Lock')}</button>
  </div>;
}

function Reset({ state, update, open, t }) {
  const [step, setStep] = useState(null);
  const [next, setNext] = useState(state.resetNext || '');
  const [saved, setSaved] = useState(false);
  return <div className="studio-content">
    <div className="studio-hero reset-hero"><Flower2 size={27}/><h1>{t('Reset Room')}</h1>
      <p>{t('Take a pause. Come back when you’re ready.')}</p></div>
    <section className="studio-section" aria-label={t('Grounding exercise')}>
      {step === null ? <>
        <h2>{t('Grounding exercise')}</h2>
        <p>{t('Five short prompts to notice what’s around you. Move at your own pace.')}</p>
        <button className="button primary" data-gesture onClick={() => setStep(0)}>{t('Begin grounding')}</button>
      </> : <>
        <p className="soft">{step + 1} / {grounding.length}</p>
        <progress max={grounding.length} value={step + 1} aria-label={t('Grounding progress')}/>
        <div role="status"><h2>{t(grounding[step][0])}</h2><p>{t(grounding[step][1])}</p></div>
        <div className="actions">
          <button className="button" data-gesture disabled={!step} onClick={() => setStep(step - 1)}>{t('Back')}</button>
          <button className="button primary" data-gesture onClick={() => setStep(step + 1 === grounding.length ? null : step + 1)}>
            {t(step + 1 === grounding.length ? 'Finish' : 'Next')}
          </button>
          <button className="button" data-gesture onClick={() => setStep(null)}>{t('End')}</button>
        </div>
      </>}
    </section>
    <div className="actions"><button className="button" data-gesture onClick={() => open('stillvoice')}>{t('Open breathing and audio')}</button>
      <button className="button" data-gesture onClick={() => open('study')}>{t('Return to Study')}</button></div>
    <form className="studio-section" onSubmit={event => { event.preventDefault(); update(prev => ({ ...prev, resetNext: next.trim() })); setSaved(true); }}>
      <label className="shell-field">{t('My next small step')}<input maxLength={180} value={next} onChange={e => { setNext(e.target.value); setSaved(false); }}/></label>
      <button className="button" data-gesture>{t('Save')}</button>
      {saved && <small role="status">{t('Saved on this device.')}</small>}
    </form>
    <button className="button studio-reference" data-gesture onClick={() => open('browser', resources[0][1])}>{t('WHO stress guide')} <ExternalLink size={15}/></button>
  </div>;
}

function Guide({ media, lastDirection, open, overlayActive, t }) {
  const canPracticeDirections = media.inputEnabled && (media.mode === 'hand' || media.mode === 'face');
  return <div className="studio-content guide-content">
    <div className="studio-hero"><Compass size={25}/><h1>{t('Guide')}</h1><p>{t('Learn the controls and try them at your own pace.')}</p></div>
    <section className="studio-section guide-topic" aria-labelledby="guide-typing">
      <h2 id="guide-typing"><Keyboard size={23} aria-hidden="true"/>{t('Accessible typing')}</h2>
      <p>In <strong>Write</strong>, open <strong>Gesture keyboard</strong> and choose a layout. You can also start in <strong>Typing Practice</strong>, which keeps practice text separate from your drafts.</p>
      <div className="guide-layouts">
        <div><h3>Large groups</h3><p>Select the group that contains your letter, then select the letter. Choose <strong>Back to groups</strong> if you opened the wrong group.</p></div>
        <div><h3>Full keyboard</h3><p>Select letters directly. With camera input, rest the pointer on a key to select it, or use a calibrated blink if that is your selection method.</p></div>
        <div><h3>Switch scan</h3><p>Choose <strong>Start scanning</strong>. When the group you want is highlighted, press <kbd>Space</kbd> or <kbd>Enter</kbd>, then do the same for the letter. You can also use <strong>Select highlight</strong>.</p></div>
      </div>
      <details>
        <summary data-gesture>Typing language, corrections, and scan speed</summary>
        <ul className="guide-steps">
          <li>Use <strong>Typing language</strong> to choose English, Hindi, or Odia. In Large groups and Full keyboard, use <strong>Backspace</strong> to remove the previous character, <strong>Undo</strong> to reverse an edit, and <strong>Phrases</strong> for common phrases.</li>
          <li>In Switch scan, try a slower <strong>Scan speed</strong> if the highlight moves too quickly. Press <kbd>Esc</kbd> while the switch keyboard has focus to pause.</li>
          <li>To use a camera as your switch, enable Hand or Face motion input first. Then choose a <strong>Camera direction</strong> and select <strong>Use camera switch</strong>. Center, pause, then move in that direction and hold briefly.</li>
        </ul>
      </details>
      <div className="actions">
        <button className="button primary" data-gesture onClick={() => open('typing')}>{t('Typing Practice')}</button>
        <button className="button" data-gesture onClick={() => open('write')}>{t('Open Write')}</button>
      </div>
    </section>
    <section className="studio-section guide-topic" aria-labelledby="guide-face">
      <h2 id="guide-face"><ScanFace size={23} aria-hidden="true"/>{t('Face control')}</h2>
      <p><strong>Face</strong> steers the pointer with small head movements. <strong>Gaze</strong> steers it with eye movements after calibration. Both use your camera.</p>
      <ol className="guide-steps">
        <li>Open <strong>Camera</strong>, choose <strong>Turn camera on</strong>, and select <strong>Face</strong> under Motion control. Sit so your face fits in the preview and wait for <strong>Tracking</strong>.</li>
        <li>Look straight ahead and choose <strong>Recenter</strong>. Then choose <strong>Enable motion input</strong>. Turn or nod slightly to move the pointer.</li>
        <li>With <strong>Dwell</strong> selected, rest the pointer over a control until it activates. Move away before selecting the same control again. Adjust <strong>Dwell timing</strong> in Camera if selections feel too fast or slow.</li>
      </ol>
      <div className="guide-layouts">
        <div><h3>Gaze and blink</h3><p>For eye steering, choose <strong>Gaze</strong> and <strong>Calibrate gaze</strong>. Confirm that both eyes are open, look at each dot, then enable motion input. A calibration that does not pass leaves the last good alignment in place. If <strong>Check gaze alignment</strong> fails, calibrate again before gaze selection. If both eyes are not visible, use Face or switch scanning.</p></div>
        <div><h3>Confirm with a blink</h3><p>In Face or Gaze, choose <strong>Calibrate blink</strong> and follow the prompts. Once <strong>Blink</strong> is available, select it. Aim at a control, briefly close both eyes together, then reopen to confirm. Ordinary blinks are ignored.</p></div>
      </div>
      <details>
        <summary data-gesture>If the pointer drifts or stops responding</summary>
        <p>Check that your face is visible and Tracking is active. Try <strong>Recenter</strong> in Face, or <strong>Check gaze alignment</strong> in Gaze. Write and Typing Practice have a <strong>Pause motion input</strong> control when motion is enabled. If tracking stays unreliable, switch to keyboard or switch scan, or use <strong>Turn camera off</strong>.</p>
      </details>
      <button className="button primary" data-gesture onClick={() => open('camera')}>{t('Open Camera')}</button>
    </section>
    <section className="studio-section"><h2>{t('Hand control')}</h2>
      <p>{t('Rest your fingers and move your palm gently to steer. Hold over a control to select it.')}</p>
      <button className="button" data-gesture onClick={() => open('camera')}>{t('Open Camera')}</button>
    </section>
    <section className="studio-section">
      <h2>{t('Practice directional gestures')}</h2>
      <p>{t('Enable Hand or Face motion input from Camera, then return here. Center, pause, move one way and hold briefly. Come back to center before trying again.')}</p>
      {canPracticeDirections && <button className="button" data-gesture onClick={() => media.setAir(!media.air)}>{t(media.air ? 'End practice' : 'Start practice')}</button>}
      <div className="studio-directions">{directions.map(({ id, name, icon: Icon }) => <span key={id} className={lastDirection === id ? 'detected' : ''}>
        <Icon size={18}/>{t(name)}</span>)}</div>
      {lastDirection && <small role="status">{t('Direction detected')} · {t(directions.find(item => item.id === lastDirection)?.name)}</small>}
    </section>
    <section className="studio-section"><h2>{t('Keyboard shortcuts')}</h2>
      <dl className="studio-list"><dt><kbd>Ctrl + \</kbd></dt><dd>{t('Enter or exit Focus Lock')}</dd>
        <dt><kbd>Escape</kbd></dt><dd>{t('Exit Focus Lock or return to dwell')}</dd>
        <dt><kbd>Ctrl + Shift + Space</kbd></dt><dd>{t('Open workspace Start')}</dd>
        {overlayActive && <><dt><kbd>Ctrl + Alt + Shift + Backspace</kbd></dt><dd>{t('Restore Windows desktop controls')}</dd>
          <dt><kbd>Ctrl + Alt + Shift + W</kbd></dt><dd>{t('Switch to Windows')}</dd></>}</dl>
    </section>
  </div>;
}

function About({ locked, t }) {
  const [native, setNative] = useState(null);
  useEffect(() => {
    let active = true;
    const desktop = globalThis.stillvoiceDesktop;
    desktop?.pc?.().then(result => { if (active) setNative(result); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const rows = [
    ['Founder', 'Hansraj Tiwari'],
    ['Workspace version', native?.version || version], ['System', native ? [native.os, native.release].join(' ') : 'Browser preview'],
    ['Architecture', native?.architecture], ['Logical processors', native?.cores ?? navigator.hardwareConcurrency],
    ['Memory', native?.memory ? native.memory + ' GB' : null], ['Electron', native?.electron],
    ['Focus Lock', locked ? 'On' : 'Off'],
  ].filter(([,value]) => value);
  return <div className="studio-content"><div className="studio-hero"><Compass size={25}/><h1>{t('About PC')}</h1><p>{t('Founder of StillVoice Workspace')}</p></div>
    <dl className="studio-list studio-section">{rows.map(([name, value]) => <div key={name}><dt>{t(name)}</dt><dd>{typeof value === 'string' ? t(value) : value}</dd></div>)}</dl>
  </div>;
}

export function WorkspaceBrowser({ opening, hidden, locked, open, t }) {
  const bridge = globalThis.stillvoiceDesktop;
  const surface = useRef(null);
  const [address, setAddress] = useState('');
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState('');
  const [status, setStatus] = useState({});
  const [error, setError] = useState('');
  const destination = webDestination(address);
  const links = address.trim() ? apps.filter(app => (app.name + ' ' + app.description).toLowerCase().includes(address.toLowerCase().trim())).slice(0, 5) : [];

  useEffect(() => bridge?.onWebStatus?.(value => {
    setStatus(value);
    if (value.url.startsWith('https://')) setAddress(value.url);
  }), [bridge]);
  useEffect(() => {
    if (!bridge?.web) return;
    if (hidden || !active || !surface.current) {
      void bridge.web('hide');
      return;
    }
    const node = surface.current;
    const layout = () => {
      const bounds = node.getBoundingClientRect();
      void bridge.web('bounds', { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
    };
    const observer = new ResizeObserver(layout);
    observer.observe(node);
    const frame = requestAnimationFrame(layout);
    addEventListener('resize', layout);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      removeEventListener('resize', layout);
      void bridge.web('hide');
    };
  }, [bridge, hidden, active]);
  useEffect(() => {
    if (!pending || !active || hidden || !bridge?.web) return;
    setPending('');
    void bridge.web('navigate', pending).then(ok => {
      if (!ok) setError('The page could not load. Check the address or network.');
    }).catch(() => setError('The page could not load. Check the address or network.'));
  }, [active, bridge, pending, hidden]);

  function navigate(value) {
    const url = webDestination(value);
    if (!url) { setError('Enter a search phrase or a public HTTPS address.'); return; }
    setAddress(value);
    setError('');
    if (bridge?.web) {
      setActive(true);
      setPending(url);
    }
  }
  useEffect(() => {
    if (opening) {
      setAddress(opening);
      if (bridge?.web) { setActive(true); setPending(webDestination(opening) || ''); }
    }
  }, [bridge, opening]);

  return <section className={'studio-browser' + (active ? ' browsing' : '')} aria-label={t('Browser')}>
    <div className="browser-toolbar">
      {bridge?.web && <div className="browser-buttons">
        <button className="button icon-button" data-gesture aria-label={t('Back')} disabled={!status.back} onClick={() => bridge.web('back')}><ArrowLeft size={18}/></button>
        <button className="button icon-button" data-gesture aria-label={t('Forward')} disabled={!status.forward} onClick={() => bridge.web('forward')}><ArrowRight size={18}/></button>
        <button className="button icon-button" data-gesture aria-label={t(status.loading ? 'Stop' : 'Reload')} disabled={!active}
          onClick={() => bridge.web(status.loading ? 'stop' : 'reload')}>{status.loading ? <Square size={16}/> : <RotateCcw size={18}/>}</button>
      </div>}
      <form onSubmit={event => {
        event.preventDefault();
        navigate(address);
        if (!bridge?.web && destination && !locked) window.open(destination, '_blank', 'noopener,noreferrer');
      }}>
        <label><Search size={18}/><input aria-label={t('Search or enter address')} maxLength={600} value={address} onChange={event => setAddress(event.target.value)}
          placeholder={t('Search or enter address')}/></label>
        <button className="button primary" data-gesture disabled={!bridge?.web && locked}>{t('Go')}</button>
      </form>
    </div>
    {(error || status.problem) && <p className="browser-status" role="status">{t(error || status.problem)}</p>}
    {active ? <div className="browser-surface" ref={surface} aria-label={t('Web page')}/> : <div className="studio-content">
      <div className="studio-hero"><Compass size={28}/><h1>{t('Browser')}</h1><p>{t('Search the web or open a secure address.')}</p></div>
      {links.length > 0 && <section className="studio-section"><h2>{t('In your workspace')}</h2><div className="actions">
        {links.map(app => <button className="button" key={app.id} data-gesture onClick={() => open(app.id)}>{t(app.name)}</button>)}</div></section>}
      <div className="studio-links">{resources.map(([name, url]) => bridge?.web
        ? <button className="button" key={url} data-gesture onClick={() => navigate(url)}>{t(name)}<ChevronRight size={17}/></button>
        : locked ? null : <a className="button" key={url} href={url} target="_blank" rel="noopener noreferrer">{t(name)}<ExternalLink size={16}/></a>)}</div>
      {!bridge?.web && <p className="soft">{t(locked ? 'Exit Focus Lock to open an external page in the browser preview.' : 'Web pages open inside the Windows app or in a new tab from this preview.')}</p>}
    </div>}
  </section>;
}

export default function Studio({ app, ...props }) {
  if (app === 'modes') return <Modes {...props}/>;
  if (app === 'reset') return <Reset {...props}/>;
  if (app === 'guide') return <Guide {...props}/>;
  return <About {...props}/>;
}
