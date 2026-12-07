import { useEffect, useState } from 'react';
import { companionUrl, pairRequest, pairingError } from './protocol.mjs';
import { StudyBridgeControls } from './StudyBridge.jsx';
import { StudyBridgeSettings } from './StudyBridgeSettings.jsx';
import './connect.css';

function Invitation({ invite, lanEnabled }) {
  const bases = invite.companionBases.length ? invite.companionBases : [window.location.origin];
  const [base, setBase] = useState(bases[0]);
  const [qr, setQr] = useState('');
  const [feedback, setFeedback] = useState('');
  const currentBase = bases.includes(base) ? base : bases[0];
  const address = companionUrl(currentBase);
  const scanLink = companionUrl(currentBase, invite.inviteToken);

  useEffect(() => {
    let current = true;
    setQr('');
    void import('qrcode').then((module) => module.default.toDataURL(scanLink, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
    })).then((image) => {
      if (current) setQr(image);
    }).catch(() => {
      // The displayed address and code are a separate pairing path.
    });
    return () => { current = false; };
  }, [scanLink]);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setFeedback('Address copied.');
    } catch {
      setFeedback('Select and copy the address shown above.');
    }
  }

  return (
    <div className="sv-invitation">
      {qr && <img className="sv-qr" alt="Scan to request a companion connection" src={qr} width="220" height="220" />}
      <div className="sv-invitation-details">
        <p>Scan the code, or open the address and enter the six digits. The invitation lasts two minutes.</p>
        <output className="sv-pair-code" aria-label="Pairing code">{invite.code}</output>
        {bases.length > 1 && (
          <label className="sv-input-label">
            Network address
            <select value={currentBase} onChange={(event) => setBase(event.target.value)}>
              {bases.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
        )}
        <code className="sv-address">{address}</code>
        <button className="sv-connect-secondary" type="button" data-gesture onClick={copyAddress}>Copy address</button>
        {feedback && <p role="status">{feedback}</p>}
        {!invite.companionBases.length && (
          <p className="sv-connect-hint">
            {lanEnabled
              ? 'This invitation only works on this PC. Connect to a private network and create a new code.'
              : 'This invitation only works on this PC. Use local network pairing for another device.'}
          </p>
        )}
      </div>
    </div>
  );
}

function DesktopNetwork({ desktop, enabled }) {
  const [status, setStatus] = useState('idle');

  async function changeMode() {
    if (status === 'restarting') return;
    setStatus('restarting');
    try {
      if (!await desktop.restartForLan(!enabled)) setStatus('error');
    } catch {
      setStatus('error');
    }
  }

  return (
    <section className="sv-connect-card sv-connect-network" aria-label="Local network pairing">
      <strong>{enabled ? 'Local network pairing is on' : 'Pairing is limited to this PC'}</strong>
      <p>
        {enabled
          ? 'Create a code for a device on the same trusted network. A restart ends any existing connection.'
          : 'To pair a phone or another PC on your private network, restart with local network pairing on.'}
      </p>
      <button className="sv-connect-secondary" type="button" data-gesture
        disabled={status === 'restarting'} onClick={changeMode}>
        {status === 'restarting' ? 'Restarting…' : enabled ? 'Restart with this PC only' : 'Restart with LAN pairing'}
      </button>
      {status === 'error' && <p className="sv-connect-error" role="status">The workspace could not restart. Try again.</p>}
    </section>
  );
}

export function Connect({ pairing, study }) {
  const { invite, pending, connected, busy, error, lastCommand, startInvite, approve, disconnect } = pairing;
  const desktop = globalThis.stillvoiceDesktop;
  const hasDesktopLan = typeof desktop?.lanEnabled === 'function' && typeof desktop?.restartForLan === 'function';
  const [lanEnabled] = useState(() => hasDesktopLan && desktop.lanEnabled());
  return (
    <section className="sv-connect" aria-label="Connect a companion">
      <header className="sv-connect-header">
        <div className="sv-connect-status"><span aria-hidden="true" />{connected ? 'Companion connected' : 'Companion controls'}</div>
        <h2>Connect a device</h2>
        <p>Use a phone or another PC to add text, undo, read aloud on the PC, or control a focus session.</p>
      </header>
      {!invite && !pending && !connected && (
        <button className="sv-connect-primary" type="button" data-gesture onClick={startInvite} disabled={busy}>
          {busy ? 'Starting…' : 'Create pairing code'}
        </button>
      )}
      {invite && <Invitation key={invite.inviteToken} invite={invite} lanEnabled={lanEnabled} />}
      {pending && (
        <div className="sv-connect-card" role="group" aria-label="Incoming connection">
          <strong>{pending.deviceName} is requesting access</strong>
          <p>Approve only the device you are trying to pair.</p>
          <button className="sv-connect-primary" type="button" data-gesture onClick={approve} disabled={busy}>Approve connection</button>
        </div>
      )}
      {lastCommand && connected && (
        <p role="status">Last action {lastCommand.ok ? 'completed' : 'could not be applied'}.</p>
      )}
      {error && <p className="sv-connect-error" role="status">{error}</p>}
      {(invite || pending || connected) && (
        <button className="sv-connect-secondary" type="button" data-gesture onClick={disconnect}>
          {connected ? 'Disconnect' : pending ? 'Decline' : 'Cancel invitation'}
        </button>
      )}
      {hasDesktopLan && <DesktopNetwork desktop={desktop} enabled={lanEnabled} />}
      {study && <StudyBridgeControls bridge={study} local/>}
      {desktop?.studyConfigure && <StudyBridgeSettings desktop={desktop} paired={Boolean(invite || pending || connected)}/>}
    </section>
  );
}

function currentInvite() {
  return new URLSearchParams(window.location.hash.slice(1)).get('pair');
}

const labels = {
  insert: 'Insert on PC',
  undo: 'Undo on PC',
  readBack: 'Read aloud on PC',
  focus: 'Focus',
  break: 'Take a break',
  resume: 'Resume',
};

function commandId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (value) => value.toString(16).padStart(2, '0')).join('');
}

export function PhoneMode() {
  const [invite, setInvite] = useState(currentInvite);
  const [code, setCode] = useState('');
  const [token, setToken] = useState(null);
  const [status, setStatus] = useState('unpaired');
  const [snapshot, setSnapshot] = useState(null);
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState(null);
  const [study, setStudy] = useState(null);
  const [studyMessage, setStudyMessage] = useState('');
  const [studyOnly, setStudyOnly] = useState(false);
  const [studyEnabled, setStudyEnabled] = useState(true);
  const [tick, setTick] = useState(Date.now);

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let stopped = false;
    let timeout;
    async function sync() {
      try {
        const update = await pairRequest('phone/sync', {}, token);
        if (stopped) return;
        setStatus(update.status);
        if (update.snapshot) setSnapshot(update.snapshot);
        if (update.result) setResult(update.result);
        setStudyEnabled(update.studyEnabled !== false);
        setStudy(update.study || null);
      } catch (requestError) {
        if (stopped) return;
        if (requestError.message === 'session_closed') {
          setError(pairingError('session_closed'));
          setToken(null);
          setSnapshot(null);
          setStudy(null);
          setStudyMessage('');
          setSubmitted(null);
          setStatus('unpaired');
        } else {
          setStatus('reconnecting');
        }
      } finally {
        if (!stopped) timeout = setTimeout(sync, 700);
      }
    }
    void sync();
    return () => {
      stopped = true;
      clearTimeout(timeout);
    };
  }, [token]);

  useEffect(() => {
    if (!submitted || result?.id !== submitted.id) return;
    if (submitted.action === 'study') {
      setStudyMessage(result.study?.message || (result.ok ? 'Received on the PC.' : pairingError(result.error)));
      setSubmitted(null);
      return;
    }
    if (result.ok) {
      if (submitted.action === 'insert') {
        setDraft((current) => current === submitted.text ? '' : current);
      }
      setMessage('Received on the PC.');
    } else {
      setError(pairingError(result.error));
    }
    setSubmitted(null);
  }, [result, submitted]);

  const timerEnd = snapshot?.timer?.endsAt;
  useEffect(() => {
    if (!timerEnd) return undefined;
    setTick(Date.now());
    const interval = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [timerEnd]);

  async function join(event) {
    event.preventDefault();
    if (busy || (!invite && !/^\d{6}$/.test(code))) return;
    setBusy(true);
    setError('');
    try {
      const deviceName = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'Phone' : 'Second PC';
      const permission = await pairRequest('phone/join', { deviceName, ...(invite ? { inviteToken: invite } : { code }) });
      setToken(permission.phoneToken);
      setStatus(permission.status);
      setStudyOnly(permission.studyOnly === true);
      setCode('');
      setResult(null);
    } catch (requestError) {
      setError(pairingError(requestError.message));
    } finally {
      setInvite(null);
      setBusy(false);
    }
  }

  async function disconnect() {
    const previous = token;
    setToken(null);
    setSnapshot(null);
    setStudy(null);
    setStudyMessage('');
    setSubmitted(null);
    setStatus('unpaired');
    setMessage('');
    setError('');
    if (previous) await pairRequest('phone/disconnect', {}, previous).catch(() => {});
  }

  async function send(action, studyRequest) {
    if (submitted || status !== 'connected') return;
    setError('');
    setMessage('');
    const id = commandId();
    const text = action === 'insert' ? draft : '';
    const documentCommand = action === 'insert' || action === 'undo' || action === 'readBack';
    const command = { id, action, payload: action === 'study' ? studyRequest : action === 'insert' ? { text } : {} };
    if (documentCommand) {
      command.documentId = snapshot?.documentId;
      command.baseRevision = snapshot?.revision;
    }
    if (action === 'insert') {
      command.selectionStart = snapshot?.selectionStart;
      command.selectionEnd = snapshot?.selectionEnd;
    }
    setSubmitted({ id, action, text });
    try {
      const accepted = await pairRequest('phone/command', command, token);
      if (accepted.result) setResult(accepted.result);
    } catch (requestError) {
      setError(pairingError(requestError.message));
      setSubmitted(null);
    }
  }

  const waiting = status === 'pending';
  const canControl = status === 'connected';
  const timerMs = timerEnd ? Math.max(0, timerEnd - tick) : snapshot?.timer?.remainingMs;
  const seconds = Number.isFinite(timerMs) ? Math.ceil(timerMs / 1000) : null;
  const timer = seconds === null ? null : String(Math.floor(seconds / 60)) + ':' + String(seconds % 60).padStart(2, '0');

  return (
    <main className="sv-phone">
      <div className="sv-phone-panel">
        <header className="sv-phone-header">
          <p>StillVoice Workspace</p>
          <h1>Companion</h1>
          <p>Control a session on your PC.</p>
        </header>
        {!window.isSecureContext && <p className="sv-connect-hint">This link uses unencrypted HTTP. Use only on a trusted private network.</p>}
        {!token && (
          <form className="sv-phone-form" onSubmit={join}>
            {!invite && (
              <label className="sv-input-label">
                Pairing code from the PC
                <input autoComplete="off" inputMode="numeric" maxLength={6} pattern="[0-9]{6}"
                  value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000" required />
              </label>
            )}
            <button className="sv-connect-primary" type="submit" disabled={busy || (!invite && code.length !== 6)}>
              {busy ? 'Requesting…' : 'Request connection'}
            </button>
          </form>
        )}
        {waiting && <p className="sv-connect-card" role="status">Approve the connection on the PC to continue.</p>}
        {status === 'reconnecting' && <p className="sv-connect-card" role="status">Looking for the PC. Keep both devices on the same network.</p>}
        {canControl && (
          <>
            <div className="sv-phone-now">
              <strong>Connected</strong>
              {snapshot?.app && <span className="sv-app-label">{snapshot.app.replaceAll('-', ' ')}</span>}
              {timer && <span aria-label="Time remaining">{timer}</span>}
            </div>
            <StudyBridgeControls bridge={{ ...study, available: studyEnabled, busy: Boolean(submitted), message: studyMessage,
              send: request => send('study', request) }}/>
            {!studyOnly && <>
            <label className="sv-input-label">
              Text to insert
              <textarea maxLength={1500} placeholder="Type here or use your keyboard’s microphone." rows={4}
                value={draft} onChange={(event) => setDraft(event.target.value)} />
            </label>
            {!snapshot?.canEdit && <p className="sv-connect-hint">Open an editable note on the PC to enable insertion.</p>}
            <button className="sv-connect-primary" type="button"
              disabled={Boolean(submitted) || !snapshot?.canEdit || !draft.trim()} onClick={() => send('insert')}>{labels.insert}</button>
            <div className="sv-phone-actions" aria-label="PC controls">
              {['undo', 'readBack', 'focus', 'break', 'resume'].map((action) => (
                <button className="sv-connect-secondary" key={action} type="button"
                  disabled={Boolean(submitted) || (action === 'undo' && !snapshot?.canUndo) || (action === 'readBack' && !snapshot?.canReadBack)}
                  onClick={() => send(action)}>{labels[action]}</button>
              ))}
            </div>
            </>}
          </>
        )}
        {submitted && <p role="status">Waiting for the PC…</p>}
        {message && <p role="status">{message}</p>}
        {error && <p className="sv-connect-error" role="status">{error}</p>}
        {token && <button className="sv-connect-secondary" type="button" onClick={disconnect}>
          {waiting ? 'Cancel request' : 'Disconnect'}
        </button>}
      </div>
    </main>
  );
}
