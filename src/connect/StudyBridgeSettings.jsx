import { useEffect, useRef, useState } from 'react';

const initialCloud = { enabled: false, endpoint: 'provider', model: '' };
const connectionLabel = {
  stopped: 'Stopped', polling: 'Listening', online: 'Connected', connecting: 'Connecting', retrying: 'Reconnecting',
};
const discordConnectionLabel = {
  stopped: 'Stopped', connecting: 'Connecting', ready: 'Connected', reconnecting: 'Reconnecting', error: 'Connection error',
};
const discordActionFeedback = {
  // Connection progress comes from the live bot status, not the action result.
  token: ['Discord token saved.', 'Could not save the Discord token. Check the token and secure storage.'],
  start: ['', 'Could not start the Discord bot. Check the token and PC internet connection.'],
  stop: ['Discord bot stopped and account approval cleared.', 'Could not stop the Discord bot. Try again.'],
  revoke: ['Discord account revoked.', 'Could not revoke the Discord account. Try again.'],
  invite: ['', 'Could not create an invitation. Check that the Discord bot is connected and no account is approved.'],
  approve: ['Discord account approved.', 'Could not approve this Discord request. It may have expired; check the status before trying again.'],
  mode: ['', 'Could not change Discord mode. Check that the bot is connected and an account is approved.'],
  messaging: ['', 'Could not change companion chat.'],
};

function DiscordExpiry({ value }) {
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>;
}

function StudyVoiceDecoder({ status, busy, onChoose, feedback }) {
  const missing = [
    !status?.speech && 'the offline English speech pack',
    !status?.decoder && 'a local FFmpeg decoder',
  ].filter(Boolean);
  return <>
    <p>{!status ? 'Checking local voice transcription…' : status.voice ? 'Local English voice transcription is ready.' :
      `Voice messages need ${missing.join(' and ')}. Text and phone keyboard dictation still work.`}</p>
    {status?.voice && status.enhancedSpeech && <p>Enhanced recognition: Whisper Small English.</p>}
    <button type="button" className="sv-connect-secondary" disabled={busy || !status}
      onClick={onChoose}>Choose local FFmpeg</button>
    {feedback && <p className="sv-connect-hint" role="status">{feedback}</p>}
  </>;
}

function DiscordSettings({ desktop, status, onStatus, decoderBusy, onChooseDecoder, decoderFeedback }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [invite, setInvite] = useState(null);
  const tokenInput = useRef(null);
  const discord = status?.discord;
  const state = discord?.state;
  const ready = state === 'ready';
  const now = Date.now();
  const pending = ready && discord.pending?.expiresAt > now ? discord.pending : null;
  const owner = discord?.owner;
  const pendingId = discord?.pending?.id;
  const ownerId = owner?.userId;
  const botName = discord?.bot?.username || discord?.bot?.id;
  const canSaveToken = Boolean(discord && status.secureStorage);

  useEffect(() => {
    if (!ready || pendingId || ownerId) setInvite(null);
  }, [ready, pendingId, ownerId]);

  async function configure(kind, input) {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    const [success, failure] = discordActionFeedback[kind];
    try {
      const result = await desktop.studyConfigure(`discord:${kind}`, input);
      if (!result) setFeedback('Keep StillVoice awake and unlocked on the PC, then try again.');
      else if (!result.ok || (kind === 'invite' && !result.invite)) setFeedback(failure);
      else {
        setInvite(kind === 'invite' ? result.invite : null);
        setFeedback(kind === 'mode' ? result.message : success);
      }
    } catch { setFeedback(failure); }
    try {
      const next = await desktop.studyConfigure('status');
      if (next) onStatus(next);
    } catch { /* The regular settings refresh can recover status. */ }
    finally { setBusy(false); }
  }

  return <details className="sv-connect-card">
    <summary>Discord · phone text and voice</summary>
    <p>Send study requests by typing, using your phone keyboard’s microphone to send text, or recording a native Discord voice message. Discord carries the messages and bot replies; bot DMs are not end-to-end encrypted.</p>
    <p role="status">{discord ? <>Bot: {discordConnectionLabel[state]}{botName && <> · <strong>{botName}</strong></>}.</> :
      status ? 'Discord settings are unavailable.' : 'Checking the desktop connection…'}
      {owner ? <> Approved account: <strong>{owner.username || owner.userId}</strong>.</> : ' No Discord account approved.'}</p>
    {(state === 'error' || discord?.error) &&
      <p className="sv-connect-hint">Check the bot token and the PC internet connection, then try starting the Discord bot again.</p>}
    {status?.secureStorage === false && <p>Secure storage is unavailable. You can still use Study Bridge on this PC.</p>}
    <p>If you can’t find the bot on your phone, add it to a private Discord setup server your phone’s Discord account can access. Open its profile there and choose <strong>Message</strong>. Use the one-to-one DM, not a server channel.</p>
    <form className="sv-study-form" onSubmit={event => {
      event.preventDefault();
      const token = tokenInput.current.value.trim();
      tokenInput.current.value = '';
      if (token) void configure('token', token);
      else setFeedback('Enter your Discord bot token.');
    }}>
      <label className="sv-input-label">Discord bot token
        <input ref={tokenInput} type="password" autoComplete="off" maxLength={256} required disabled={!canSaveToken}
          placeholder={discord?.configured ? 'Replace the saved token' : 'Paste from the Discord Developer Portal'}/>
      </label>
      <button type="submit" className="sv-connect-secondary" disabled={busy || !canSaveToken}>Save Discord token</button>
    </form>
    <div className="sv-phone-actions">
      {discord?.configured && (state === 'stopped' || state === 'error') &&
        <button type="button" className="sv-connect-secondary" disabled={busy} onClick={() => configure('start')}>Start Discord bot</button>}
      {ready && !owner &&
        <button type="button" className="sv-connect-secondary" disabled={busy}
          onClick={() => configure('invite')}>Create Discord invitation</button>}
      {state && state !== 'stopped' &&
        <button type="button" className="sv-connect-secondary" disabled={busy} onClick={() => configure('stop')}>Stop Discord bot</button>}
      {owner && <button type="button" className="sv-connect-secondary" disabled={busy}
        onClick={() => configure('revoke')}>Revoke Discord account</button>}
    </div>
    {ready && !owner && !pending && invite?.expiresAt > now && invite.expiresAt === discord.inviteExpiresAt &&
      <p role="status">Send <code>!pair {invite.code}</code> to the bot in its DM before <DiscordExpiry value={invite.expiresAt}/>.</p>}
    {pending && <>
      <p role="status">Discord account <strong>{pending.username || pending.userId}</strong>{pending.username && <> (ID: <code>{pending.userId}</code>)</>} requested access. Approve only your own account, or create a new invitation to discard this request. It expires at <DiscordExpiry value={pending.expiresAt}/>.</p>
      <button type="button" className="sv-connect-primary" disabled={busy}
        onClick={() => configure('approve', pending.id)}>Approve Discord account</button>
    </>}
    {ready && owner && <>
      <label className="sv-input-label">Discord execution mode
        <select value={discord.mode} disabled={busy} onChange={event => void configure('mode', event.target.value)}>
          <option value="review">Review</option>
          <option value="instant">Instant</option>
        </select>
      </label>
      <p><strong>Review</strong> previews notes, tasks, and timer changes before applying them. <strong>Instant</strong> applies supported text commands, including keyboard dictation, right away. Native voice messages and <code>Ask:</code> requests still require review. The choice lasts for this Discord session; changing it clears the current Discord preview and undo control.</p>
      <label className="setting-row">Let my companion chat over Discord/Telegram (messages are not end-to-end encrypted)
        <input type="checkbox" checked={discord.messaging === true} disabled={busy}
          onChange={event => void configure('messaging', event.target.checked)}/>
      </label>
    </>}
    <p>Try <code>Open Study</code> as a normal DM, or send <code>!help</code> to see commands. Send <code>!review &lt;request&gt;</code> to request a preview in either mode. Use Discord’s <strong>Reply</strong> on the bot’s current preview with <code>!edit changed request</code>, <code>!confirm</code>, or <code>!cancel</code>. Reply to the matching receipt with <code>!undo</code>. These are chat messages, not Discord slash commands.</p>
    <p>Record native voice with Discord’s own voice-message button. StillVoice transcribes short English commands on this PC; check the transcript in the preview.
      {status?.voiceLimits && <> Use clips of at most {status.voiceLimits.seconds} seconds and {status.voiceLimits.bytes / 1024} KiB.</>}
      {' '}Uploaded audio files and other attachments aren’t supported.</p>
    <StudyVoiceDecoder status={status && { decoder: status.decoder, speech: discord?.speech ?? status.speech,
      voice: discord?.voice ?? status.voice, enhancedSpeech: discord?.enhancedSpeech }}
      busy={busy || decoderBusy} onChoose={onChooseDecoder} feedback={decoderFeedback}/>
    {feedback && <p className="sv-connect-hint" role="status">{feedback}</p>}
  </details>;
}

export function StudyBridgeSettings({ desktop, paired }) {
  const [status, setStatus] = useState(null);
  const [usb, setUsb] = useState(null);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [decoderFeedback, setDecoderFeedback] = useState(null);
  const [invite, setInvite] = useState(null);
  const [cloud, setCloud] = useState(initialCloud);
  const tokenInput = useRef(null);
  const keyInput = useRef(null);

  useEffect(() => {
    let active = true;
    let timer;
    async function refresh() {
      try {
        const next = await desktop.studyConfigure('status');
        if (active && next) {
          setStatus(next);
          setCloud(current => current.model ? current :
            { enabled: next.providerEnabled, endpoint: next.endpoint, model: next.model });
        }
      } catch { /* Leave local study controls available during an IPC failure. */ }
      if (active) timer = setTimeout(refresh, 1200);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [desktop]);

  async function run(operation, fallback, decoderCard) {
    const report = decoderCard ? message => setDecoderFeedback({ card: decoderCard, message }) : setFeedback;
    setBusy(true);
    report('');
    try {
      const result = await operation();
      report(result?.message || fallback);
      if (result?.invite) setInvite(result.invite);
    } catch { report('Could not complete the request. Keep StillVoice awake and try again.'); }
    try {
      const next = await desktop.studyConfigure('status');
      if (next) setStatus(next);
    } catch { /* The regular settings refresh can recover status. */ }
    finally { setBusy(false); }
  }
  function configure(kind, input) {
    if (['revoke', 'stop', 'token', 'approve'].includes(kind)) setInvite(null);
    void run(() => desktop.studyConfigure(kind, input), 'Settings are unavailable while the workspace is locked.');
  }
  function chooseDecoder(card) {
    if (!busy) void run(() => desktop.studyConfigure('decoder'), 'Settings are unavailable while the workspace is locked.', card);
  }
  async function scan() {
    const next = await desktop.studyUsb('status');
    setUsb(next);
    setAddress(next?.links.some(link => link.address === address) ? address : next?.links[0]?.address || '');
    return { message: next?.links.length ? 'USB tether adapter detected.' : 'No supported USB tether adapter detected.' };
  }

  return (
    <div className="sv-study-settings" aria-label="Study Bridge setup">
      <details className="sv-connect-card">
        <summary>Telegram · phone text and voice</summary>
        <p>Use a private chat with your own bot. Telegram carries the messages and recordings; bot chats are not end-to-end encrypted.</p>
        <p>{status ? `Bot: ${connectionLabel[status.telegramState] ?? status.telegramState}.` : 'Checking the desktop connection…'}
          {status?.owner ? ` Approved sender: ${status.owner}.` : ' No phone approved.'}</p>
        {status?.telegramError && <p className="sv-connect-hint">{status.telegramError}</p>}
        {status?.secureStorage === false && <p>Secure storage is unavailable. You can still use Study Bridge on this PC.</p>}
        <form className="sv-study-form" onSubmit={event => {
          event.preventDefault();
          const value = tokenInput.current.value.trim();
          tokenInput.current.value = '';
          configure('token', value);
        }}>
          <label className="sv-input-label">Telegram bot token
            <input ref={tokenInput} type="password" autoComplete="off" maxLength={121} required
              placeholder={status?.telegramConfigured ? 'Replace the saved token' : 'Paste from BotFather'}/>
          </label>
          <button type="submit" className="sv-connect-secondary" disabled={busy || !status?.secureStorage}>Save and start bot</button>
        </form>
        <div className="sv-phone-actions">
          {!status?.telegramRunning && status?.telegramConfigured &&
            <button type="button" className="sv-connect-secondary" disabled={busy} onClick={() => configure('start')}>Start bot</button>}
          {status?.telegramRunning && <>
            <button type="button" className="sv-connect-secondary" disabled={busy || Boolean(status.owner)}
              onClick={() => configure('invite')}>Create Telegram invitation</button>
            <button type="button" className="sv-connect-secondary" disabled={busy} onClick={() => configure('stop')}>Stop bot</button>
          </>}
          {status?.owner && <button type="button" className="sv-connect-secondary" disabled={busy}
            onClick={() => configure('revoke')}>Revoke Telegram phone</button>}
        </div>
        {invite && <p>In your bot’s private chat, send <code>/pair {invite.code}</code> before the invitation expires.</p>}
        {status?.pending && <p>
          Sender <strong>{status.pending.userId}</strong> requested access. Verify it’s your phone.{' '}
          <button type="button" className="sv-connect-primary" disabled={busy}
            onClick={() => configure('approve', status.pending.id)}>Approve Telegram phone</button>
        </p>}
        <StudyVoiceDecoder status={status} busy={busy} onChoose={() => chooseDecoder('telegram')}
          feedback={decoderFeedback?.card === 'telegram' && decoderFeedback.message}/>
      </details>
      <DiscordSettings desktop={desktop} status={status} onStatus={setStatus} decoderBusy={busy}
        onChooseDecoder={() => chooseDecoder('discord')} decoderFeedback={decoderFeedback?.card === 'discord' && decoderFeedback.message}/>
      {desktop.studyUsb && <details className="sv-connect-card">
        <summary>USB · cable companion</summary>
        <p>Enable USB tethering on the phone and check for the cable connection. On the cable link, only Study Bridge is available.</p>
        <button type="button" className="sv-connect-secondary" disabled={busy} onClick={() => void run(scan)}>Check USB tether</button>
        {usb?.base ? <>
          <p>Open <code className="sv-address">{usb.base}/phone</code> on the phone and create a pairing code above.</p>
          <button type="button" className="sv-connect-secondary" disabled={busy} onClick={() => void run(async () => {
            const result = await desktop.studyUsb('change', null);
            setUsb(await desktop.studyUsb('status'));
            return result;
          })}>Stop USB link</button>
        </> : usb?.links.length > 0 && <>
          <label className="sv-input-label">USB adapter
            <select value={address} onChange={event => setAddress(event.target.value)}>
              {usb.links.map(link => <option key={link.address} value={link.address}>{link.name} ({link.address})</option>)}
            </select>
          </label>
          {paired && <p>Close the existing pairing before starting the USB link.</p>}
          <button type="button" className="sv-connect-primary" disabled={busy || paired || !address} onClick={() => void run(async () => {
            const result = await desktop.studyUsb('change', address);
            setUsb(await desktop.studyUsb('status'));
            return result;
          })}>Start USB link</button>
        </>}
      </details>}
      <details className="sv-connect-card">
        <summary>Command Code · optional language help</summary>
        <p>Only text after <code>Ask:</code> is sent to Command Code. Keep note content in the separate note field. The model proposes actions; it cannot save notes or start a timer.</p>
        <form className="sv-study-form" onSubmit={event => {
          event.preventDefault();
          const key = keyInput.current.value.trim();
          keyInput.current.value = '';
          configure('provider', { ...cloud, ...(key ? { key } : {}) });
        }}>
          <label className="sv-input-label">Command Code API key
            <input ref={keyInput} type="password" autoComplete="off" maxLength={508}
              placeholder={status?.providerConfigured ? 'Saved securely; leave blank to keep it' : 'Optional; stored securely'}/>
          </label>
          <label className="sv-input-label">Account endpoint
            <select value={cloud.endpoint} onChange={event => setCloud({ ...cloud, endpoint: event.target.value })}>
              <option value="provider">Provider</option><option value="moat">MOAT</option>
            </select>
          </label>
          <label className="sv-input-label">Model
            <select value={cloud.model} onChange={event => setCloud({ ...cloud, model: event.target.value })}>
              {status?.models?.map(model => <option key={model} value={model}>{model}</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={cloud.enabled} onChange={event => setCloud({ ...cloud, enabled: event.target.checked })}/>
            {' '}Allow cloud help for explicit Ask requests</label>
          <div className="sv-phone-actions">
            <button className="sv-connect-secondary" type="submit" disabled={busy || !cloud.model || !status?.secureStorage}>Save cloud settings</button>
            <button className="sv-connect-secondary" type="button" disabled={busy || !status?.providerEnabled}
              onClick={() => configure('test')}>Test saved model</button>
          </div>
        </form>
      </details>
      {feedback && <p className="sv-connect-hint" role="status">{feedback}</p>}
    </div>
  );
}
