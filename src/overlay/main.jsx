import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Feather, LockKeyhole, Monitor, PanelsTopLeft, Search, Settings2, Timer, X } from 'lucide-react';
import { apps, remainingMs, timeLabel } from '../core/workspace.mjs';
import { languageInfo, localize } from '../core/shell.mjs';
import { DateTray, DisplayControls, LanguagePicker, Notifications, SwitchToWindows } from '../SystemPanels.jsx';
import { PowerChoices } from '../DesktopControls.jsx';
import { AppIcon, PaperInk, PaperMark, paperPins } from '../PaperIcons.jsx';
import '../styles.css';
import '../desktop-controls.css';
import '../paper.css';
import './overlay.css';

const bridge = globalThis.stillvoiceDesktop;
const dock = location.hash === '#dock';
const desktopDefaults = { pinLabels: true, clockVisible: true };

function App() {
  const [model, setModel] = useState({});
  useEffect(() => {
    let received = false;
    const stop = bridge?.onOverlayModel(value => { received = true; setModel(value); });
    void bridge?.overlayModel().then(value => { if (value && !received) setModel(value); }).catch(() => {});
    return () => { received = true; stop?.(); };
  }, []);

  const state = model.workspace ?? {};
  const locale = languageInfo(state.preferences?.language);
  const t = label => localize(locale.id, label);
  const formatDate = (time, options) => new Intl.DateTimeFormat(locale.locale, options).format(time);
  const act = (action, value) => bridge.overlayAction(action, value);
  const options = state.desktopOptions ?? desktopDefaults;
  useEffect(() => { document.documentElement.lang = locale.id; }, [locale.id]);

  if (!model.active) return null;
  if (dock) return <Dock state={state} options={options} panel={model.panel} act={act} t={t} formatDate={formatDate}/>;
  return <Panel key={model.panel} model={model} state={state} act={act} t={t} formatDate={formatDate}/>;
}

function Dock({ state, options, panel, act, t, formatDate }) {
  const [now, setNow] = useState(Date.now);
  const running = state.focus?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(clock);
  }, [running]);

  const show = name => act('panel', name);
  const pinned = state.preferences?.pins ?? [];
  return <nav className={'taskbar showcase-dock' + (options.compactBar ? ' compact-bar' : '') +
      (state.preferences?.barLayout === 'centered' ? ' bar-centered' : '') +
      (state.preferences?.barMotion ? ' bar-motion' : '')} aria-label={t('Taskbar')}
      onContextMenu={event => { event.preventDefault(); void act('settings-page', 'taskbar-settings'); }}>
    <div className="taskbar-start">
      <button className="paper-start-button" aria-expanded={panel === 'start'} onClick={() => show('start')}><PaperMark size={25}/><span>{t('Start')}</span></button>
      <button aria-label={t('Window switcher')} aria-expanded={panel === 'switcher'} onClick={() => show('switcher')}><PanelsTopLeft size={20}/></button>
      {pinned.map(id => {
        const app = apps.find(item => item.id === id);
        if (!app) return null;
        return <button className="pin showcase-pin" key={id} aria-label={t(app.name)} title={t(app.name)}
          aria-current={state.app === id ? 'page' : undefined} onClick={() => act('open-app', id)}>
          <AppIcon id={id} size={22}/>{options.pinLabels && <span>{t(app.name)}</span>}
        </button>;
      })}
    </div>
    {['running', 'paused'].includes(state.focus?.status) && <button className="tray-timer" onClick={() => act('open-app', 'focus')}
      aria-label="Open running focus session"><Timer size={18}/>{timeLabel(remainingMs(state.focus, now), state.focus.mode === 'stopwatch')}</button>}
    <div className="taskbar-end">
      <button onClick={() => act('cirrus')} aria-label="Quill"><Feather size={21}/><span>Quill</span></button>
      <button aria-expanded={panel === 'quick'} aria-label={t('Quick settings')} onClick={() => show('quick')}><Settings2 size={21}/><span>{t('Quick settings')}</span></button>
      <DateTray expanded={panel === 'notices'} toggle={() => show('notices')} notices={state.notices ?? []}
        quiet={state.preferences?.dnd} t={t} formatDate={formatDate} clockVisible={options.clockVisible}/>
      {(state.cameraLive || state.micOn) && <button className="live-device" onClick={() => show('quick')}>
        {[state.cameraLive && 'Camera on', state.micOn && 'Mic on'].filter(Boolean).join(' · ')}</button>}
    </div>
  </nav>;
}

function Panel({ model, state, act, t, formatDate }) {
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  const kind = model.panel;
  if (!kind) return null;

  if (kind === 'lock') return <main className="showcase-lock" aria-label={t('StillVoice lock screen')}>
    <LockKeyhole size={38} aria-hidden/>
    <h1>StillVoice</h1>
    <button className="button" autoFocus onClick={() => act('unlock')}>{t('Return to StillVoice')}</button>
  </main>;

  const title = t({ start: 'Start', switcher: 'Window switcher', quick: 'Quick settings', notices: 'Notifications' }[kind]);
  return <main className="showcase-panel" aria-label={title} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); void act('dismiss'); }
  }}>
    <header><h1>{title}</h1><button ref={kind === 'start' || kind === 'switcher' ? null : first}
      className="button icon-button" aria-label={t('Close')} onClick={() => act('dismiss')}><X size={18}/></button></header>
    {kind === 'start' && <Launcher model={model} state={state} act={act} t={t}/>}
    {kind === 'switcher' && <Switcher windows={model.windows} act={act} t={t} first={first}/>}
    {kind === 'quick' && <Quick state={state} act={act} t={t}/>}
    {kind === 'notices' && <Notifications notices={state.notices ?? []} quiet={state.preferences?.dnd}
      openApp={id => act('open-app', id)} dismiss={id => act('dismiss-notice', id)} t={t} formatDate={formatDate}/>}
    {model.error && <p role="status" className="showcase-error">{t(model.error)}</p>}
  </main>;
}

function Launcher({ model, state, act, t }) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const filter = query.trim().toLowerCase();
  const matches = (...words) => words.some(word => word?.toLowerCase().includes(filter));
  const pinned = !filter && !all;
  const internal = pinned ? paperPins.map(id => apps.find(app => app.id === id)) :
    apps.filter(app => matches(t(app.name), app.name, app.description));
  const native = model.apps.filter(app => matches(app.name));
  const drafts = filter ? (state.drafts ?? []).filter(draft => matches(draft.title)) :
    pinned ? (state.drafts ?? []).slice(0, 3) : [];
  return <>
    <label className="start-search"><Search size={18}/><input autoFocus maxLength={120} value={query}
      onChange={event => setQuery(event.target.value)} aria-label={t('Search apps or drafts')} placeholder={t('Search apps or drafts')}/></label>
    {!filter && <button className="button launcher-all" aria-pressed={all} onClick={() => setAll(!all)}>{t('All apps')}</button>}
    <div className="showcase-list">
      {internal.length > 0 && <section><h2>{t(pinned ? 'Pinned' : 'Workspace apps')}</h2>
        <div className="showcase-apps paper-launcher-apps">{internal.map(app => <button className="button" key={app.id} title={app.description}
          onClick={() => act('open-app', app.id)}><AppIcon id={app.id} size={30}/>{t(app.name)}</button>)}</div></section>}
      {native.length > 0 && <section><h2>{t('Windows apps')}</h2>
        <div className="showcase-apps">{native.map(app => <button className="button" key={app.id}
          onClick={() => act('launch-app', app.id)}><Monitor size={17}/>{app.name}</button>)}</div></section>}
      {drafts.length > 0 && <section><h2>{t(pinned ? 'Recent' : 'Drafts')}</h2><div className="showcase-apps">{drafts.map(draft =>
        <button className="button" key={draft.id} onClick={() => act('open-draft', draft.id)}>{draft.title}</button>)}</div></section>}
      {internal.length === 0 && native.length === 0 && drafts.length === 0 && <p role="status">{t('No matches.')}</p>}
    </div>
    <PowerChoices run={value => act('power', value)} t={t}/>
  </>;
}

function Switcher({ windows, act, t, first }) {
  const choices = useRef(null);
  return <ul className="showcase-switcher" ref={choices} onKeyDown={event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...choices.current.querySelectorAll('button')];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (index + buttons.length + (event.key === 'ArrowDown' ? 1 : -1)) % buttons.length;
    buttons[next].focus();
  }}>
    <li><button className="button" ref={first} onClick={() => act('focus')}><PaperMark size={25}/>StillVoice Workspace</button></li>
    {windows.map(win => <li key={win.id}><button className="button" onClick={() => act('activate-window', win.id)}
      title={win.title}><Monitor size={19}/><span>{win.title}</span>{win.minimized && <small>{t('Minimized')}</small>}</button></li>)}
  </ul>;
}

function Quick({ state, act, t }) {
  const preferences = state.preferences ?? { brightness: 100, language: 'en' };
  const settings = (key, value) => act('setting', { key, value });
  return <div className="showcase-quick">
    <SwitchToWindows disconnect={() => act('disconnect')} t={t}/>
    <DisplayControls preferences={preferences} volume={state.volume ?? 0.8} settings={settings} t={t}/>
    <button className="button" onClick={() => act('open-app', 'modes')}>{t('Modes')}</button>
    <button className="button" onClick={() => act('focus-lock')}>{t(state.focusLocked ? 'Exit Focus Lock' : 'Enter Focus Lock')}</button>
    <button className="button" onClick={() => act('camera')}>{t(state.cameraEnabled ? 'Turn camera off' : 'Turn camera on')}</button>
    <button className="button" onClick={() => state.micOn ? act('stop-mic') : act('open-app', 'write')}>
      {t(state.micOn ? 'Stop microphone' : 'Mic off · open dictation')}</button>
    <button className="button" onClick={() => act('open-app', 'connect')}>{t(state.phoneConnected ? 'Phone connected' : 'Pair a phone')}</button>
    <button className="button" aria-pressed={Boolean(state.quiet)} onClick={() => settings('quiet', !state.quiet)}>{t('Quiet View')}</button>
    <button className="button" aria-pressed={Boolean(preferences.dnd)} onClick={() => settings('dnd', !preferences.dnd)}>{t('Do not disturb')}</button>
    <LanguagePicker value={preferences.language} change={value => settings('language', value)} t={t}/>
    {state.soundActive && <button className="button" onClick={() => act('stop-sound')}>{t('Stop playback')}</button>}
    <button className="button" onClick={() => act('settings-page', 'personalization-settings')}>{t('Personalize')}</button>
    <button className="button" onClick={() => act('settings-page', 'taskbar-settings')}>{t('Taskbar settings')}</button>
    <button className="button" onClick={() => act('open-app', 'settings')}>{t('Settings')}</button>
  </div>;
}

createRoot(document.getElementById('root')).render(<><PaperInk/><App/></>);
