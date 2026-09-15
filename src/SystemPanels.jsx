import { useEffect, useState } from 'react';
import { Bell, Bluetooth, CalendarDays, Clock3, Monitor, Sun, Volume2, Wifi, X } from 'lucide-react';
import { apps } from './core/workspace.mjs';
import { languages } from './core/shell.mjs';

export function LanguagePicker({ value, change, t }) {
  return <label className="shell-field">{t('Language')}<select value={value} onChange={event => change(event.target.value)}>
    {languages.map(language => <option key={language.id} value={language.id} lang={language.id}>{language.name}</option>)}
  </select></label>;
}

export function TaskbarPreferences({ preferences, desktopOptions, settings, t }) {
  return <section id="taskbar-settings">
    <h2>{t('Taskbar')}</h2>
    <div className="shell-columns">
      <label className="shell-field">{t('Taskbar layout')}<select value={preferences.barLayout} onChange={e => settings('barLayout', e.target.value)}>
        <option value="left">{t('Left')}</option><option value="centered">{t('Centered')}</option>
      </select></label>
      <label className="shell-field">{t('Taskbar animation')}<select value={preferences.barMotion ? 'gentle' : 'off'} onChange={e => settings('barMotion', e.target.value === 'gentle')}>
        <option value="gentle">{t('Gentle')}</option><option value="off">{t('Off')}</option>
      </select></label>
    </div>
    {[
      ['compactBar', 'Compact taskbar'],
      ['pinLabels', 'Show pinned app labels'],
      ['clockVisible', 'Show date and time'],
    ].map(([key, label]) => <label className="setting-row" key={key}>{t(label)}
      <input type="checkbox" data-gesture checked={desktopOptions[key]} onChange={event => settings(key, event.target.checked)}/>
    </label>)}
    <fieldset className="pin-picker">
      <legend>{t('Pinned apps')} <small>{preferences.pins.length} / 4</small></legend>
      <div>{apps.map(app => {
        const pinned = preferences.pins.includes(app.id);
        return <label key={app.id}><input type="checkbox" data-gesture checked={pinned} disabled={!pinned && preferences.pins.length === 4}
          onChange={event => settings('pins', event.target.checked ? [...preferences.pins, app.id] : preferences.pins.filter(id => app.id !== id))}/>
          {t(app.name)}</label>;
      })}</div>
    </fieldset>
  </section>;
}

export function DisplayControls({ preferences, volume, settings, t }) {
  const [feedback, setFeedback] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine);
    addEventListener('online', refresh);
    addEventListener('offline', refresh);
    return () => { removeEventListener('online', refresh); removeEventListener('offline', refresh); };
  }, []);
  async function open(kind) {
    if (!globalThis.stillvoiceDesktop?.systemSettings) {
      setFeedback(kind === 'wifi' ? (online ? 'The browser is online. Open Windows Settings to change Wi-Fi.' : 'The browser is offline. Open Windows Settings to change Wi-Fi.')
        : 'Open the Windows app to reach device settings.');
      return;
    }
    try {
      setFeedback(await globalThis.stillvoiceDesktop.systemSettings(kind) ? '' : 'Windows could not open this settings page.');
    } catch {
      setFeedback('Windows could not open this settings page.');
    }
  }
  return <>
    <div className="shell-tiles">
      <button className="system-tile" data-gesture onClick={() => open('wifi')}><Wifi size={20}/><span>{t('Wi-Fi')}</span></button>
      <button className="system-tile" data-gesture onClick={() => open('bluetooth')}><Bluetooth size={20}/><span>{t('Bluetooth')}</span></button>
      <button className="system-tile" data-gesture onClick={() => open('display')}><Monitor size={20}/><span>{t('Display settings')}</span></button>
    </div>
    <label className="system-slider"><Sun size={18}/><span>{t('Brightness')}</span>
      <input type="range" min="45" max="100" value={preferences.brightness} onChange={e => settings('brightness', Number(e.target.value))}/>
      <output>{Math.round(preferences.brightness)}%</output></label>
    <label className="system-slider"><Volume2 size={18}/><span>{t('Volume')}</span>
      <input type="range" min="0" max="1" step=".05" value={volume} onChange={e => settings('volume', Number(e.target.value))}/>
      <output>{Math.round(volume * 100)}%</output></label>
    {feedback && <p className="soft" role="status">{t(feedback)}</p>}
  </>;
}

export function SwitchToWindows({ disconnect, t }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function switchAccount() {
    setPending(true);
    setFailed(false);
    try { setFailed(!await disconnect()); }
    catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <div>
    <button className="button" data-gesture disabled={pending} onClick={switchAccount}><Monitor size={18}/>{t('Switch to Windows')}</button>
    {failed && <p className="soft" role="status">{t('Windows could not disconnect this session.')}</p>}
  </div>;
}

export function DateTray({ expanded, toggle, notices, t, formatDate, quiet, clockVisible = true }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  const count = notices.filter(item => !quiet || item.urgent).length;
  return <button className="date-tray" type="button" data-gesture aria-label={t('Notifications')}
    aria-expanded={expanded} onClick={toggle}>
    {clockVisible && <span className="tray-date-pair"><time>{formatDate(now, { hour: 'numeric', minute: '2-digit' })}</time>
      <time>{formatDate(now, { day: 'numeric', month: 'short' })}</time></span>}
    <span className="tray-bell"><Bell size={19}/>{count > 0 && <i aria-hidden="true"/>}</span>
  </button>;
}

export function Notifications({ notices, quiet, openApp, dismiss, t, formatDate }) {
  return <section className="flyout notifications-panel" aria-label={t('Notifications')}>
    <div className="notifications-header"><div><h2>{t('Notifications')}</h2>
      <p><CalendarDays size={16}/>{formatDate(Date.now(), { dateStyle: 'full' })}</p></div>
      <button className="button" data-gesture onClick={() => openApp('clock')}><Clock3 size={16}/>{t('Open Clock')}</button>
    </div>
    {quiet && <p className="soft">{t('Do not disturb')}</p>}
    {notices.length ? <ul>{notices.map(item => <li key={item.id} className={item.urgent ? 'urgent' : ''}>
      <button className="notification-open" data-gesture onClick={() => openApp(item.app)}><strong>{item.title}</strong>
        <small>{item.app === 'assignments' || item.app === 'clock' ? t(item.detail) : item.detail}</small></button>
      <button className="button icon-button" data-gesture aria-label={t('Dismiss') + ' ' + item.title} onClick={() => dismiss(item.id)}><X size={17}/></button>
    </li>)}</ul> : <p className="campus-empty">{t('No notifications')}</p>}
  </section>;
}
