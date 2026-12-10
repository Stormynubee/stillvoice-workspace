import { useEffect, useState } from 'react';
import { confirmationFor, validateAction } from '../../core/pc-actions.mjs';

export default function PcPanel({ instant = false, onClose }) {
  const [preview, setPreview] = useState(null);
  const [receipt, setReceipt] = useState('');
  const [off, setOff] = useState(false);
  const [left, setLeft] = useState(0);
  const [windows, setWindows] = useState([
    { id: 'window-1', name: 'Notepad' },
    { id: 'window-2', name: 'Reader' },
  ]);

  useEffect(() => {
    if (!preview?.countdown) return undefined;
    const timer = setInterval(() => {
      const remaining = Math.max(0, preview.endsAt - Date.now());
      setLeft(Math.ceil(remaining / 1000));
      if (remaining <= 0) setPreview(null);
    }, 200);
    return () => clearInterval(timer);
  }, [preview]);

  useEffect(() => {
    function stop() { setOff(true); setPreview(null); setReceipt('Hands off. PC actions are paused.'); }
    addEventListener('stillvoice:hands-off', stop);
    return () => removeEventListener('stillvoice:hands-off', stop);
  }, []);

  function ask(id, params, source = 'button') {
    if (off) return;
    const checked = validateAction(id, params);
    const gate = confirmationFor(checked, { instant, source });
    if (!checked || gate.reason === 'rejected') return;
    if (gate.countdown) {
      setPreview({ checked, endsAt: Date.now() + 10_000, countdown: true });
      setLeft(10);
      return;
    }
    if (gate.confirm) setPreview({ checked, countdown: false });
    else void run(checked);
  }

  async function run(checked) {
    const desktop = globalThis.stillvoiceDesktop;
    if (!desktop?.pcAction) {
      setReceipt(checked.tier === 0 ? checked.preview : 'PC control needs SysBridge (npm run make)');
      setPreview(null);
      return;
    }
    const result = await desktop.pcAction({ id: checked.id, params: checked.params, source: 'button' });
    setReceipt(result?.message || checked.preview);
    setPreview(null);
  }

  return <section className="pc-panel" role="dialog" aria-label="Help with my PC">
    <h2>Help with my PC</h2>
    <button type="button" className="button" aria-pressed={off} onClick={() => {
      setOff(value => !value);
      setPreview(null);
      setReceipt(off ? 'PC actions are on again.' : 'Hands off. PC actions are paused.');
    }}>Hands off</button>
    <div className="actions">
      <button type="button" className="button" onClick={() => ask('volume', { op: 'down' })}>Volume down</button>
      <button type="button" className="button" onClick={() => ask('snap', { hwnd: windows[0].id, side: 'left' })}>Snap left</button>
      <button type="button" className="button" onClick={() => ask('open-folder', { name: 'downloads' })}>Open Downloads</button>
      <button type="button" className="button" onClick={() => setWindows(windows)}>Show my windows</button>
      <button type="button" className="button" onClick={() => ask('power', { op: 'lock' })}>Lock the PC</button>
    </div>
    <ul>{windows.map((item, index) => <li key={item.id}><button type="button" className="button" onClick={() => ask('switch-window', { hwnd: item.id })}>{index + 1}. {item.name}</button></li>)}</ul>
    {preview && <div className="pc-preview">
      <p>{preview.countdown ? 'Lock the PC in ' + left + ' seconds.' : preview.checked.preview}</p>
      {preview.countdown ? <button type="button" className="button" onClick={() => { setPreview(null); setReceipt('Cancelled.'); }}>Cancel</button>
        : <><button type="button" className="button" onClick={() => void run(preview.checked)}>Do it</button>
          <button type="button" className="button" onClick={() => setPreview(null)}>No</button></>}
    </div>}
    {receipt && <p role="status">{receipt}</p>}
    <button type="button" className="button" onClick={onClose}>Close</button>
  </section>;
}
