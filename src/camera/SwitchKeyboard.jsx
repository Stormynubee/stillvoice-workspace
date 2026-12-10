import { useEffect, useRef, useState } from 'react';
import { createActivationGate, scanDelay } from '../core/accessible-typing.mjs';

const switchDirections = [
  ['up', 'Lift'], ['right', 'Right'], ['left', 'Left'], ['down', 'Lower'],
];

export default function SwitchKeyboard({ groups, media, speed, setSpeed, blocked }) {
  const [active, setActive] = useState(false);
  const [direction, setDirection] = useState('up');
  const [index, setIndex] = useState(0);
  const [path, setPath] = useState([]);
  const panel = useRef(null);
  const hold = useRef(0);
  const held = useRef(false);
  const acquire = useRef(null);
  const gate = useRef(null);
  if (!gate.current) gate.current = createActivationGate();
  const { setScanSwitch, scanSwitch, inputEnabled, canEnableMotion, motionPaused } = media ?? {};
  const cameraReady = inputEnabled && canEnableMotion && !motionPaused;

  const currentGroup = path.reduce((parent, id) => (parent?.keys ?? groups).find(item => item.id === id), null);
  const options = currentGroup ? [...currentGroup.keys, { id: 'back', label: 'Back to groups', action: () => setPath(prev => prev.slice(0, -1)), keepPath: true }]
    : [...groups, { id: 'pause', label: 'Pause scan', action: pause }];
  const indexInView = index % Math.max(1, options.length);

  function back() { setPath([]); setIndex(0); }
  function pause() {
    setActive(false);
    setScanSwitch?.('');
    back();
  }
  function start(camera = '') {
    gate.current.reset();
    back();
    if (camera) setScanSwitch?.(camera);
    setActive(true);
    panel.current?.focus({ preventScroll: true });
  }
  function activate(item) {
    if (item.keys) {
      setPath(prev => [...prev, item.id]);
      setIndex(0);
    } else {
      item.action();
      if (item.keepPath) setIndex(0);
      else back();
    }
  }
  function activateCurrent() {
    if (active && !blocked && gate.current.accept(performance.now())) activate(options[indexInView]);
  }
  acquire.current = { activateCurrent, pause };

  useEffect(() => () => setScanSwitch?.(''), [setScanSwitch]);
  useEffect(() => {
    if (!active || blocked) return;
    const tick = setInterval(() => {
      if (!document.hidden && document.hasFocus()) setIndex(step => step + 1);
    }, scanDelay(speed));
    return () => clearInterval(tick);
  }, [active, speed, path, blocked]);
  useEffect(() => {
    if (!active || blocked) return;
    function key(event) {
      if (!panel.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      if (event.target instanceof Element && event.target.closest('select, textarea, input, [contenteditable=true]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        acquire.current.pause();
      }
      if (['Enter', ' '].includes(event.key) && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        acquire.current.activateCurrent();
      }
    }
    const camera = () => acquire.current.activateCurrent();
    addEventListener('keydown', key, true);
    addEventListener('stillvoice:typing-switch', camera);
    return () => {
      removeEventListener('keydown', key, true);
      removeEventListener('stillvoice:typing-switch', camera);
    };
  }, [active, blocked]);

  return <section className="switch-board" tabIndex={-1} ref={panel} aria-label="Switch keyboard">
    <div className="switch-settings">
      <label>Scan speed <select value={scanDelay(speed)} onChange={event => setSpeed(Number(event.target.value))}>
        <option value={600}>Fast · 0.6s</option><option value={900}>Medium · 0.9s</option>
        <option value={1300}>Slow · 1.3s</option><option value={1800}>Easy pace · 1.8s</option>
      </select></label>
      {cameraReady && <label>Camera direction <select value={direction} onChange={event => {
        setDirection(event.target.value);
        if (scanSwitch) setScanSwitch(event.target.value);
      }}>{switchDirections.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
    </div>
    <div className="actions">
      <button className="button" type="button" data-gesture onClick={active ? pause : () => start()}>{active ? 'Pause scanning' : 'Start scanning'}</button>
      <button className="button" type="button" data-gesture onClick={() => dispatchEvent(new Event('stillvoice:too-much'))}>Too much</button>
      {cameraReady && !scanSwitch && <button className="button" type="button" data-gesture onClick={() => start(direction)}>Use camera switch</button>}
      {active && <button className="button primary switch-select" type="button" data-gesture
        onPointerDown={() => {
          const wait = Number(localStorage.getItem('stillvoice.stuck.longPress')) || 1500;
          held.current = false;
          hold.current = setTimeout(() => { hold.current = 0; held.current = true; dispatchEvent(new Event('stillvoice:stuck-self')); }, wait);
        }}
        onPointerUp={() => { if (hold.current) { clearTimeout(hold.current); hold.current = 0; } }}
        onPointerLeave={() => { if (hold.current) { clearTimeout(hold.current); hold.current = 0; } }}
        onClick={() => { if (held.current) { held.current = false; return; } activateCurrent(); }}>Select highlight</button>}
    </div>
    <p className="soft">{cameraReady && scanSwitch ? 'Return to center, pause, then move in your chosen direction and hold briefly.' : 'Use Space, Enter, or Select highlight when the scan is running.'}</p>
    {!cameraReady && <p className="soft">For a camera switch, enable Hand or Face motion input in Camera first.</p>}
    <div className="gesture-groups switch-grid" aria-label={currentGroup ? currentGroup.label + ' keys' : 'Scan groups'}>
      {options.map((item, slot) => <button className="gesture-key" key={item.id} type="button" data-gesture
        aria-current={active && slot === indexInView ? 'true' : undefined} onClick={() => activate(item)}>{item.label}</button>)}
    </div>
  </section>;
}
