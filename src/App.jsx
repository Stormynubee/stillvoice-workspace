import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines, Bell, BookOpen, Calculator, CalendarDays, Camera as CameraIcon, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardCheck, ClipboardList, Clock3, Cloud,
  FileText, Flower2, Folder, GraduationCap, Headphones, Layers, Library, Maximize, Mic, Minus, MonitorSmartphone,
  Compass, Globe, Image, LockKeyhole, Monitor, Pencil, RotateCcw, Search, Settings2, Square, Timer, Users, X,
} from 'lucide-react';
import { apps, createInitialState, draftOf, editDocument, focusAction, newDraft, normalizeState, nowDate, remainingMs, timeLabel } from './core/workspace.mjs';
import { bootProfile } from './core/boot-profile.mjs';
import { commandKey } from './core/studio.mjs';
import { campusOf, campusNotices, dueAlarms } from './core/campus.mjs';
import { languageInfo, localize, shellPreferences } from './core/shell.mjs';
import { DateTray, DisplayControls, LanguagePicker, Notifications, SwitchToWindows, TaskbarPreferences } from './SystemPanels.jsx';
import { desktopPreferences, wakeShortcut } from './core/desktop-preferences.mjs';
import { ContextMenu, Personalization, PowerChoices, PowerScreen, useCustomWallpaper } from './DesktopControls.jsx';
import Studio, { DirectionPad, WorkspaceBrowser } from './Studio.jsx';
import { Focus, StillVoice, Study, Write } from './Student.jsx';
import { useDictation, useSound } from './media.js';
import { useCamera } from './camera/useCamera.js';
import { version } from '../package.json';
import GestureKeyboard from './camera/GestureKeyboard.jsx';
import TypingPractice from './camera/TypingPractice.jsx';
import { Connect, usePairing } from './connect/index.jsx';
import './campus.css';
import './desktop-controls.css';

const Camera = lazy(() => import('./camera/Camera.jsx'));
const Tools = lazy(() => import('./tools/Tools.jsx'));
const Campus = lazy(() => import('./Campus.jsx'));
const STORE_KEY = 'stillvoice.workspace.v1';
const icons = {
  study: BookOpen, write: Pencil, files: Folder, reader: BookOpen, focus: Timer, calculator: Calculator,
  camera: CameraIcon, recorder: AudioLines, stillvoice: Headphones, connect: MonitorSmartphone,
  settings: Settings2, flashcards: Layers, whiteboard: Square, lab: ClipboardList,
  clock: Clock3, roster: Users, attendance: ClipboardCheck, assignments: ClipboardList,
  timetable: CalendarDays, grades: GraduationCap, notices: Bell, resources: Library,
  modes: Compass, reset: Flower2, guide: BookOpen, about: Monitor, browser: Globe, typing: Pencil,
};
const tools = new Set(['files', 'reader', 'calculator', 'recorder', 'flashcards', 'whiteboard', 'lab']);
const campusApps = new Set(['clock', 'roster', 'attendance', 'assignments', 'timetable', 'grades', 'notices', 'resources']);
const studioApps = new Set(['modes', 'reset', 'guide', 'about']);

function initial() {
  try {
    return normalizeState(JSON.parse(localStorage.getItem(STORE_KEY)));
  } catch {
    return createInitialState();
  }
}

function AppIcon({ id, size = 21 }) {
  const Icon = icons[id] ?? FileText;
  return <Icon size={size} strokeWidth={1.7} aria-hidden/>;
}

function scrollWindow(event, direction) {
  const panel = event.currentTarget.closest('.caption')?.nextElementSibling;
  panel?.scrollBy({ top: direction * Math.max(100, panel.clientHeight * 0.66), behavior: 'instant' });
}

function useSnapshotClock(running) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    refresh();
    if (!running) return;
    const timer = setInterval(refresh, 250);
    document.addEventListener('visibilitychange', refresh);
    globalThis.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      globalThis.removeEventListener('focus', refresh);
    };
  }, [running]);
  return now;
}

function MicrophonePicker({ id, onChange, active }) {
  const [mics, setMics] = useState([]);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices) return;
    let mounted = true;
    const refresh = () => void devices.enumerateDevices().then(all => {
      if (mounted) setMics(all.filter(device => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default'));
    }).catch(() => {});
    refresh();
    devices.addEventListener('devicechange', refresh);
    return () => { mounted = false; devices.removeEventListener('devicechange', refresh); };
  }, [active]);
  return <label>Microphone source<select value={mics.some(mic => mic.deviceId === id) ? id : ''} onChange={e => onChange(e.target.value)} disabled={active}>
    <option value="">System default</option>
    {mics.map((mic, index) => <option value={mic.deviceId} key={mic.deviceId}>{mic.label || 'Microphone ' + (index + 1)}</option>)}
  </select></label>;
}

function StartMenu({ openApp, state, onDraft, runPower, t }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('study');
  const filter = query.trim().toLowerCase();
  const entries = apps.filter(app => filter
    ? (t(app.name) + ' ' + app.name + ' ' + app.description).toLowerCase().includes(filter)
    : group === 'all' || app.group === group);
  const priority = ['flashcards', 'whiteboard', 'lab', 'study', 'write', 'reader'];
  if (group === 'study' && !filter) entries.sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id));
  const drafts = filter ? state.drafts.filter(draft => draft.title.toLowerCase().includes(filter)) : [];
  return <section className="flyout start-menu" aria-label="Start menu">
    <label className="start-search"><Search size={18}/><input autoFocus placeholder={t('Search apps or drafts')} aria-label={t('Search apps or drafts')} value={query} onChange={e => setQuery(e.target.value)}/></label>
    <div className="segmented">{[['study', 'Study tools'], ['school', 'School tools'], ['all', 'All apps']].map(([id, name]) =>
      <button key={id} data-gesture aria-pressed={group === id} onClick={() => setGroup(id)}>{t(name)}</button>)}</div>
    <div className="start-grid">{entries.map(app => <button key={app.id} title={app.description} onClick={() => openApp(app.id)} data-gesture>
      <AppIcon id={app.id} size={28}/><span>{t(app.name)}</span>
    </button>)}</div>
    {drafts.map(draft => <button className="button draft-result" key={draft.id} data-gesture onClick={() => onDraft(draft.id)}><FileText size={17}/>{draft.title}<ChevronRight size={16}/></button>)}
    {!entries.length && !drafts.length && <p className="soft">No matches.</p>}
      <PowerChoices run={runPower} t={t}/>
  </section>;
}

function Cirrus({ state, draft, close, onRequest, request, proposal, apply, t }) {
  const [command, setCommand] = useState('');
  return <aside className="cirrus-panel" aria-label={t('Cirrus companion')}>
    <div className="cirrus-heading"><Cloud size={22}/><strong>Cirrus</strong><button className="button icon-button" data-gesture aria-label="Close Cirrus" onClick={close}><X size={19}/></button></div>
    <small>{t('Ready offline')}</small>
    <div className="cirrus-actions">{['Help me plan', 'Read this back', 'Take a break', 'Show my deadlines', 'Open attendance'].map(action => <button className="button" data-gesture key={action} onClick={() => onRequest(action)}>{t(action)}</button>)}</div>
    <form className="inside-form" onSubmit={event => { event.preventDefault(); if (command.trim()) { onRequest(command); setCommand(''); } }}><label>{t('Ask Cirrus')}<input maxLength={180} value={command} onChange={e => setCommand(e.target.value)} placeholder={t('Open Reader')}/></label><button className="button primary" data-gesture>{t('Send')}</button></form>
    {request && <p className="cirrus-note" role="status">{request}</p>}
    {proposal?.type === 'task' && <div className="proposal"><ul>{proposal.steps.map(step => <li key={step}>{step}</li>)}</ul><button className="button" data-gesture onClick={apply}>Add to assignment</button></div>}
    {proposal?.type === 'edit' && <div className="proposal"><p><strong>Before</strong> {proposal.before}</p><p><strong>After</strong> {proposal.after}</p><button className="button primary" data-gesture onClick={apply}>Apply to draft</button></div>}
    {proposal?.type === 'card' && <div className="proposal"><p><strong>Prompt</strong> {proposal.front}</p><p><strong>Answer</strong> {proposal.back}</p><button className="button primary" data-gesture onClick={apply}>Save to Flashcards</button></div>}
    <small>{draft ? 'Try “Tidy selected text”.' : state.tasks.length ? 'Try “Start a 25 minute focus session”.' : 'Try “Open Study”.'}</small>
  </aside>;
}

export default function App({ mood }) {
  const [state, setState] = useState(initial);
  const [overlayActive, setOverlayActive] = useState(false);
  const overlayAction = useRef(null);
  const stateRef = useRef(state);
  const [startup] = useState(() => bootProfile(mood, state.resumeApp));
  const [mode, setMode] = useState(startup.mood);
  const [focusLocked, setFocusLocked] = useState(false);
  const [webEntry, setWebEntry] = useState('');
  const [lastDirection, setLastDirection] = useState('');
  const [appearanceOverrides, setAppearanceOverrides] = useState(startup.appearance);
  const appearance = { ...state.settings, ...appearanceOverrides };
  const preferences = shellPreferences(appearance);
  const desktopOptions = desktopPreferences(appearance);
  const wallpaper = useCustomWallpaper();
  const locale = languageInfo(preferences.language);
  const t = label => localize(locale.id, label);
  const formatDate = (date, options) => new Intl.DateTimeFormat(locale.locale, options).format(date);
  const [app, setApp] = useState(startup.app);
  const appRef = useRef(app);
  const [popup, setPopup] = useState(null);
  const [power, setPower] = useState('awake');
  const [contextMenu, setContextMenu] = useState(null);
  const [settingsTarget, setSettingsTarget] = useState(null);
  const [cirrus, setCirrus] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [recorderActive, setRecorderActive] = useState(false);
  const [cirrusMessage, setCirrusMessage] = useState('');
  const [proposal, setProposal] = useState(null);
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));
  const [today, setToday] = useState(nowDate);
  const breakOrigin = useRef(startup.app === 'stillvoice' ? state.resumeApp : state.breakOrigin || 'study');
  const media = useCamera();
  const sound = useSound(state.settings.volume);
  const now = useSnapshotClock(state.focus.status === 'running');
  const update = useCallback(next => {
    const value = typeof next === 'function' ? next(stateRef.current) : next;
    if (value !== stateRef.current) {
      stateRef.current = value;
      setState(value);
      try { localStorage.setItem(STORE_KEY, JSON.stringify(value)); setSaveFailed(false); }
      catch { setSaveFailed(true); }
    }
    return value;
  }, []);
  useEffect(() => { document.documentElement.lang = locale.id; }, [locale.id]);
  useEffect(() => {
    function refresh() {
      if (power === 'shutdown' || power === 'restart' || power === 'refresh') return;
      setToday(nowDate());
      const campus = campusOf(stateRef.current);
      const time = Date.now();
      const alarms = dueAlarms(campus.alarms, time);
      if (!alarms.length) return;
      const ids = new Set(alarms.map(alarm => alarm.id));
      update(previous => ({ ...previous, campus: { ...campus,
        alarms: campus.alarms.map(alarm => ids.has(alarm.id) ? { ...alarm, fired: true } : alarm) } }));
      if (alarms.some(alarm => time - alarm.at < 120_000)) playAlarm(stateRef.current.settings.volume);
    }
    refresh();
    const check = setInterval(refresh, 1000);
    addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(check);
      removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [update, power]);
  useEffect(() => {
    if (power === 'awake') return;
    function keydown(event) {
      if (!wakeShortcut(event) && !(power === 'sleep' && ['Escape', 'Enter', ' '].includes(event.key))) return;
      if (power !== 'sleep' && power !== 'shutdown') return;
      event.preventDefault();
      event.stopPropagation();
      wakePower();
    }
    addEventListener('keydown', keydown, true);
    return () => removeEventListener('keydown', keydown, true);
  }, [power]);
  useEffect(() => {
    if (power !== 'restart' && power !== 'refresh') return;
    const reduce = appearance.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const transition = setTimeout(() => location.reload(), reduce ? 170 : 660);
    return () => clearTimeout(transition);
  }, [power, appearance.reducedMotion]);
  useEffect(() => {
    if (app !== 'settings' || !settingsTarget) return;
    document.getElementById(settingsTarget)?.scrollIntoView({ block: 'start' });
    setSettingsTarget(null);
  }, [app, settingsTarget]);
  const edit = action => update(previous => editDocument(previous, action));
  function settings(key, value) {
    setAppearanceOverrides(previous => {
      if (!Object.hasOwn(previous, key)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
    update(previous => ({ ...previous, settings: { ...previous.settings, [key]: value } }));
  }
  const currentDraft = draftOf(state);
  const dictation = useDictation({
    stopAudio: sound.stop, edit, getDraft: () => draftOf(stateRef.current),
    recorderActive, microphoneId: state.settings.microphoneId,
  });
  const micOn = dictation.active || recorderActive;
  function stopMic() {
    if (dictation.active) dictation.stop();
    else if (recorderActive) globalThis.dispatchEvent(new Event('stillvoice:stop-microphone'));
    else dictation.discard();
  }
  function runPower(mode) {
    if (power !== 'awake') return;
    setPopup(null);
    setContextMenu(null);
    sound.stop();
    globalThis.speechSynthesis?.cancel();
    dictation.discard();
    if (recorderActive) globalThis.dispatchEvent(new Event('stillvoice:stop-microphone'));
    if (media.enabled) media.setEnabled(false);
    document.querySelectorAll('audio, video').forEach(player => player.pause());
    setPower(mode);
  }
  function wakePower() {
    setPower('awake');
    requestAnimationFrame(() => document.querySelector('.taskbar-start > button')?.focus({ preventScroll: true }));
  }
  function showContext(event, kind, keyboard = false) {
    if (kind === 'desktop' && event.target !== event.currentTarget) return;
    event.preventDefault();
    event.stopPropagation();
    setPopup(null);
    const trigger = event.target instanceof HTMLElement ? event.target : event.currentTarget;
    const bounds = trigger.getBoundingClientRect();
    setContextMenu({ kind, trigger, x: keyboard ? bounds.left + 8 : event.clientX, y: keyboard ? bounds.top : event.clientY });
  }
  function contextKey(event, kind) {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) showContext(event, kind, true);
  }
  function openSettings(target) {
    openApp('settings');
    setSettingsTarget(target);
  }
  async function toggleFocusLock() {
    const desktop = globalThis.stillvoiceDesktop;
    const next = !focusLocked;
    if (desktop?.focusLock) {
      try { setFocusLocked(await desktop.focusLock(next)); } catch { /* Existing window remains usable. */ }
      return;
    }
    setFocusLocked(next);
    try {
      if (next && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!next && document.fullscreenElement) await document.exitFullscreen();
    } catch { /* Browser previews can use the in-workspace lock controls. */ }
  }
  function applyMode(choice) {
    const profile = bootProfile(choice.id, 'study');
    setMode(profile.mood);
    setAppearanceOverrides(profile.appearance);
    openApp(choice.app);
  }
  function openStudio(id, address) {
    if (id === 'stillvoice') { takeBreak(); return; }
    if (id === 'browser') setWebEntry(address || '');
    openApp(id);
  }
  function runDirection(action) {
    if (power !== 'awake') return;
    if (app === 'guide') { setLastDirection(action); return; }
    if (action === 'left') setPopup(current => current === 'start' ? null : 'start');
    if (action === 'right') { setPopup(null); setCirrus(current => !current); }
    if (action === 'up' || action === 'down') {
      const pane = document.querySelector('.app-window > .caption')?.nextElementSibling;
      pane?.scrollBy({ top: (action === 'up' ? -1 : 1) * Math.max(100, pane.clientHeight * .6) });
    }
  }
  useEffect(() => {
    const desktop = globalThis.stillvoiceDesktop;
    desktop?.shortcutState?.(power === 'awake');
    return () => desktop?.shortcutState?.(false);
  }, [power]);
  useEffect(() => {
    const desktop = globalThis.stillvoiceDesktop;
    let present = true;
    desktop?.focusLock?.().then(value => { if (present) setFocusLocked(value); }).catch(() => {});
    const stop = desktop?.onFocusLock?.(value => setFocusLocked(value));
    return () => { present = false; stop?.(); };
  }, []);
  useEffect(() => {
    function startShortcut() {
      if (power === 'awake') { setContextMenu(null); setPopup(current => current === 'start' ? null : 'start'); }
    }
    const desktop = globalThis.stillvoiceDesktop;
    const stop = desktop?.onStartShortcut?.(startShortcut);
    function keys(event) {
      if (power !== 'awake') return;
      if (event.key === 'Escape' && media.air && !focusLocked) {
        media.setAir(false);
        return;
      }
      const action = commandKey(event);
      if (action === 'lock' || (focusLocked && event.key === 'Escape')) {
        event.preventDefault();
        void toggleFocusLock();
      } else if (action === 'start' || action === 'meta') {
        event.preventDefault();
        if (action !== 'meta' || !focusLocked) startShortcut();
      }
    }
    const motion = event => runDirection(event.detail);
    addEventListener('keydown', keys);
    addEventListener('stillvoice:direction', motion);
    return () => {
      stop?.();
      removeEventListener('keydown', keys);
      removeEventListener('stillvoice:direction', motion);
    };
  }, [app, power, focusLocked, media.air, media.setAir]);
  function openApp(id) {
    if (id && !apps.some(item => item.id === id)) return;
    if ((id === 'write' || id === 'typing') && media.air) media.setAir(false);
    if (appRef.current === 'write' && id !== 'write') dictation.discard();
    if (appRef.current === 'recorder' && id !== 'recorder' && recorderActive) stopMic();
    appRef.current = id;
    setApp(id);
    setPopup(null);
    if (id && id !== 'stillvoice') update(previous => previous.resumeApp === id ? previous : { ...previous, resumeApp: id });
  }
  function selectDraft(id) {
    update(previous => previous.drafts.some(draft => draft.id === id) ? { ...previous, activeDraftId: id } : previous);
  }
  function openDraft(id) { selectDraft(id); openApp('write'); }
  function makeDraft() {
    update(previous => newDraft(previous));
    openApp('write');
  }
  function openWriteTask(task) {
    if (!task) { openApp('write'); return; }
    const liveTask = stateRef.current.tasks.find(item => item.id === task.id);
    if (liveTask?.draftId && stateRef.current.drafts.some(draft => draft.id === liveTask.draftId)) {
      openDraft(liveTask.draftId);
      return;
    }
    update(previous => {
      const next = newDraft(previous, task.title);
      return { ...next, tasks: next.tasks.map(item => item.id === task.id ? { ...item, draftId: next.activeDraftId } : item) };
    });
    openApp('write');
  }
  function act(action, payload) {
    update(previous => {
      const focus = focusAction(previous.focus, action, Date.now(), payload);
      return focus === previous.focus ? previous : { ...previous, focus };
    });
  }
  function startFocus(taskId) {
    if (taskId) act('task', { taskId });
    if (stateRef.current.focus.status === 'idle') act('start');
    openApp('focus');
  }
  function takeBreak() {
    if (appRef.current !== 'stillvoice') {
      breakOrigin.current = appRef.current || 'study';
      update(previous => ({ ...previous, breakOrigin: breakOrigin.current }));
    }
    if (stateRef.current.focus.status === 'running' && stateRef.current.focus.phase === 'focus') act('pause');
    openApp('stillvoice');
  }
  function resume() {
    sound.stop();
    openApp(breakOrigin.current || 'study');
  }
  function speak(text) {
    if (!text?.trim() || micOn || !globalThis.speechSynthesis) return false;
    const local = globalThis.speechSynthesis.getVoices().filter(voice => voice.localService);
    if (!local.length) return false;
    sound.stop();
    document.querySelectorAll('audio').forEach(player => player.pause());
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 12000));
    utterance.voice = local.find(voice => voice.lang.startsWith('en')) || local[0];
    utterance.volume = stateRef.current.settings.volume;
    globalThis.speechSynthesis.speak(utterance);
    return true;
  }
  function readDraft() {
    const draft = draftOf(stateRef.current);
    return draft ? speak(draft.body.slice(draft.selectionStart, draft.selectionEnd) || draft.body) : false;
  }
  function snapshot() {
    const live = stateRef.current;
    const draft = draftOf(live);
    return {
      app: appRef.current, documentId: draft?.id ?? null, revision: draft?.revision ?? 0,
      selectionStart: draft?.selectionStart ?? 0, selectionEnd: draft?.selectionEnd ?? 0,
      canEdit: appRef.current === 'write' && Boolean(draft), canUndo: appRef.current === 'write' && Boolean(draft?.history.length),
      canReadBack: Boolean(draft?.body), timer: {
        phase: live.focus.phase, status: live.focus.status, remainingMs: remainingMs(live.focus), deadline: live.focus.deadline,
      },
    };
  }
  function onPairCommand(command) {
    if (power !== 'awake') return { ok: false, error: 'unavailable' };
    const current = snapshot();
    if (['insert', 'undo'].includes(command.action)) {
      if (!current.canEdit || command.documentId !== current.documentId || command.baseRevision !== current.revision ||
        (command.action === 'insert' && (command.selectionStart !== current.selectionStart || command.selectionEnd !== current.selectionEnd))) {
        return { ok: false, error: 'stale_document' };
      }
      edit(command.action === 'insert' ? { type: 'insert', text: command.payload?.text } : { type: 'undo' });
    } else if (command.action === 'readBack') {
      if (!readDraft()) return { ok: false, error: 'readback_unavailable' };
    } else if (command.action === 'focus') startFocus();
    else if (command.action === 'break') takeBreak();
    else if (command.action === 'resume') resume();
    else return { ok: false, error: 'action_not_allowed' };
    return { ok: true, snapshot: snapshot() };
  }
  const pairing = usePairing({ snapshot: snapshot(), onCommand: onPairCommand });
  useEffect(() => {
    if (state.focus.status !== 'running' || state.focus.mode === 'stopwatch' || now < state.focus.deadline) return;
    act('tick');
  }, [now, state.focus.status, state.focus.mode, state.focus.deadline]);
  useEffect(() => {
    function escape(event) {
      if (event.key !== 'Escape') return;
      if (popup) setPopup(null);
      else if (cirrus) setCirrus(false);
    }
    globalThis.addEventListener('keydown', escape);
    return () => globalThis.removeEventListener('keydown', escape);
  }, [popup, cirrus]);
  useEffect(() => {
    const listener = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', listener);
    void globalThis.stillvoiceDesktop?.fullscreen?.().then(setFullscreen).catch(() => {});
    return () => document.removeEventListener('fullscreenchange', listener);
  }, []);
  async function exhibition() {
    try {
      if (globalThis.stillvoiceDesktop?.setFullscreen) {
        const active = await globalThis.stillvoiceDesktop.fullscreen();
        setFullscreen(await globalThis.stillvoiceDesktop.setFullscreen(!active));
      } else if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setCirrusMessage('Full screen is unavailable here. Your workspace is still open.');
      setCirrus(true);
    }
  }
  function ask(command) {
    const shortcuts = ['Help me plan', 'Read this back', 'Take a break', 'Show my deadlines', 'Open attendance'];
    const value = (shortcuts.find(label => t(label).toLowerCase() === command.trim().toLowerCase()) ?? command.trim()).toLowerCase();
    setProposal(null);
    if (/deadlines|due assignments|upcoming assignments/.test(value)) {
      const pending = campusOf(stateRef.current).assignments.filter(item => item.status === 'pending')
        .sort((a, b) => a.due.localeCompare(b.due)).slice(0, 3);
      setCirrusMessage(pending.length ? pending.map(item => item.title + ' · ' + item.due).join(' / ') : t('No pending assignments.'));
      openApp('assignments');
      return;
    }
    if (/make.*flashcard|create.*flashcard/.test(value)) {
      const draft = draftOf(stateRef.current);
      const back = draft?.body.slice(draft.selectionStart, draft.selectionEnd).trim() || '';
      if (!back) { setCirrusMessage('Select the passage you want on the back of the flashcard.'); return; }
      if (back.length > 1500) { setCirrusMessage('Select a shorter passage for this flashcard.'); return; }
      setProposal({ type: 'card', documentId: draft.id, revision: draft.revision, front: 'What should I remember from ' + draft.title + '?', back });
      setCirrusMessage('Review the draft card. You can edit it in Flashcards.');
      return;
    }
    if (/^(find|suggest|show|choose).*(poem|image|ambient|meditation|binaural)/.test(value)) {
      const item = ['poem', 'image', 'ambient', 'meditation', 'binaural'].find(tag => value.includes(tag));
      takeBreak();
      sound.select(item);
      setCirrusMessage('I opened that choice in StillVoice.');
      return;
    }
    if (/take a break|stillvoice break|quieter/.test(value)) {
      if (value.includes('quieter')) settings('quiet', true);
      else takeBreak();
      setCirrusMessage(value.includes('quieter') ? 'Quiet View is on.' : 'Your place is saved. Choose a StillVoice break.');
      return;
    }
    if (/read.*back|read selected/.test(value)) {
      setCirrusMessage(readDraft() ? 'Reading the selected text or current draft.' : 'Open a draft with text and use an installed voice for readback.');
      return;
    }
    if (/plan|checklist/.test(value)) {
      const task = stateRef.current.tasks.find(item => item.id === stateRef.current.focus.taskId) || stateRef.current.tasks.find(item => !item.completed);
      if (!task) { setCirrusMessage('Add an assignment in Study first.'); return; }
      setProposal({ type: 'task', id: task.id, steps: ['Identify the part you want to finish', 'Work through one small section', 'Read it back and check your answer'] });
      setCirrusMessage('A short plan for ' + task.title + '.');
      return;
    }
    if (/tidy|clean up/.test(value)) {
      const draft = draftOf(stateRef.current);
      const before = draft?.body.slice(draft.selectionStart, draft.selectionEnd) || '';
      if (!before) { setCirrusMessage('Select the text you want me to tidy.'); return; }
      const after = before.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;!?])/g, '$1').trim();
      if (before === after) { setCirrusMessage('The selected spacing already looks tidy.'); return; }
      setProposal({ type: 'edit', id: draft.id, revision: draft.revision, start: draft.selectionStart, end: draft.selectionEnd, before, after });
      setCirrusMessage('Review the proposed spacing changes.');
      return;
    }
    if (/start.*(focus|minute)/.test(value)) {
      const minutes = /\b(\d{1,3})\b/.exec(value)?.[1];
      if (minutes && stateRef.current.focus.status === 'idle') act('configure', { focus: minutes, minutes });
      startFocus();
      setCirrusMessage('Focus is open.');
      return;
    }
    if (value === 'resume') { resume(); setCirrusMessage('Workspace restored.'); return; }
    if (value.startsWith('open ')) {
      const entry = apps.find(item => [item.name, t(item.name)].some(name => name.toLowerCase() === value.slice(5).trim()));
      if (entry) { openApp(entry.id); setCirrusMessage(entry.name + ' opened.'); return; }
    }
    setCirrusMessage('Try opening an app, starting focus, planning an assignment, or tidying selected text.');
  }
  function applyProposal() {
    if (proposal?.type === 'task') {
      update(previous => ({ ...previous, tasks: previous.tasks.map(task => task.id === proposal.id
        ? { ...task, checklist: [...task.checklist, ...proposal.steps.filter(step => !task.checklist.some(item => (item.text || item) === step))] } : task) }));
      setCirrusMessage('Checklist added.');
    }
    if (proposal?.type === 'edit') {
      const draft = draftOf(stateRef.current);
      if (draft?.id !== proposal.id || draft.revision !== proposal.revision) setCirrusMessage('The draft changed. Request a new preview.');
      else {
        edit({ type: 'select', start: proposal.start, end: proposal.end });
        edit({ type: 'insert', text: proposal.after });
        setCirrusMessage('Spacing changed. Undo is available in Write.');
      }
    }
    if (proposal?.type === 'card') {
      const draft = draftOf(stateRef.current);
      if (draft?.id !== proposal.documentId || draft.revision !== proposal.revision) {
        setCirrusMessage('The draft changed. Request a new card.');
      } else if ((stateRef.current.tools.cards?.length || 0) >= 200) {
        setCirrusMessage('This deck is full. Export or remove a card first.');
      } else {
        const id = crypto.randomUUID();
        update(previous => ({
          ...previous, tools: {
            ...previous.tools, activeCardId: id,
            cards: [...(previous.tools.cards || []), { id, front: proposal.front, back: proposal.back }],
          },
        }));
        openApp('flashcards');
        setCirrusMessage('Card saved.');
      }
    }
    setProposal(null);
  }
  const open = apps.find(item => item.id === app);
  const keyboardOptions = { media, locale: locale.id, preferences: state.settings, setPreference: settings,
    blocked: Boolean(popup || contextMenu || power !== 'awake') };
  const appContent = () => {
    if (app === 'browser') return <WorkspaceBrowser opening={webEntry} hidden={Boolean(popup || contextMenu || cirrus || power !== 'awake' || media.air)}
      locked={focusLocked} open={openStudio} t={t}/>;
    if (studioApps.has(app)) return <Studio app={app} mode={mode} applyMode={applyMode} locked={focusLocked} toggleLock={toggleFocusLock}
      state={state} update={update} media={media} lastDirection={lastDirection} open={openStudio} overlayActive={overlayActive} t={t}/>;
    if (campusApps.has(app)) return <Campus key={app} app={app} state={state} update={update} t={t} formatDate={formatDate} openApp={openApp}/>;
    if (app === 'study') return <Study state={state} update={update} onWriteTask={openWriteTask} onFocus={startFocus}/>;
    if (app === 'typing') return <TypingPractice {...keyboardOptions} onWrite={() => openApp('write')}/>;
    if (app === 'write') return <Write draft={currentDraft} edit={edit} onNew={makeDraft} onRead={readDraft} onBreak={takeBreak}
      onTitle={title => update(previous => ({ ...previous, drafts: previous.drafts.map(draft => draft.id === previous.activeDraftId ? { ...draft, title } : draft) }))}
      dictation={dictation} Keyboard={GestureKeyboard} gestureMode={media.inputEnabled} saveFailed={saveFailed}
      keyboardOptions={{ ...keyboardOptions, memory: state.drafts.map(item => item.body) }} onPractice={() => openApp('typing')}/>;
    if (app === 'focus') return <Focus timer={state.focus} date={now} act={act} tasks={state.tasks} onWrite={openWriteTask}/>;
    if (app === 'stillvoice') return <StillVoice sound={sound} onResume={resume} reduced={appearance.reducedMotion} volume={state.settings.volume} setVolume={value => settings('volume', value)}/>;
    if (app === 'camera') return <Camera media={media}/>;
    if (app === 'connect') return <Connect pairing={pairing}/>;
    if (app === 'settings') return <div className="app-page settings-page">
      <div className="view-heading"><h1>{t('Settings')}</h1><small className="workspace-version">StillVoice v{version}</small></div>
      <section><h2>{t('Appearance')}</h2>
        <LanguagePicker value={preferences.language} change={value => settings('language', value)} t={t}/>
        <label className="setting-row">{t('Quiet View')}<input type="checkbox" data-gesture checked={appearance.quiet} onChange={e => settings('quiet', e.target.checked)}/></label>
        <label className="setting-row">{t('Larger text')}<input type="checkbox" data-gesture checked={appearance.largeText} onChange={e => settings('largeText', e.target.checked)}/></label>
        <label className="setting-row">{t('Reduce motion')}<input type="checkbox" data-gesture checked={appearance.reducedMotion} onChange={e => settings('reducedMotion', e.target.checked)}/></label>
        <label className="setting-row">{t('Do not disturb')}<input type="checkbox" data-gesture checked={preferences.dnd} onChange={e => settings('dnd', e.target.checked)}/></label>
      </section>
      <div id="personalization-settings"><Personalization preferences={desktopOptions} custom={wallpaper} settings={settings} t={t}/></div>
      <TaskbarPreferences preferences={preferences} desktopOptions={desktopOptions} settings={settings} t={t}/>
      <section><h2>{t('Devices')}</h2><MicrophonePicker id={state.settings.microphoneId} onChange={value => settings('microphoneId', value)} active={micOn}/>
        <button className="button" data-gesture onClick={() => openApp('camera')}><CameraIcon size={17}/> {t('Camera and gesture settings')}</button></section>
      <section><h2>{t('Workspace')}</h2><button className="button" data-gesture onClick={exhibition}><Maximize size={18}/> {t(fullscreen ? 'Exit full screen' : 'Enter full screen')}</button>
        <button className="button" data-gesture onClick={toggleFocusLock}><LockKeyhole size={18}/> {t(focusLocked ? 'Exit Focus Lock' : 'Enter Focus Lock')}</button>
        <button className="button" data-gesture onClick={() => openApp('about')}><Monitor size={18}/> {t('About PC')}</button>
        <button className="button" data-gesture onClick={() => openApp('connect')}><MonitorSmartphone size={19}/> {t('Pair a device')}</button></section>
    </div>;
    if (tools.has(app)) return <Tools
      app={app} state={state} update={update} openApp={openApp} selectDraft={selectDraft}
      speechActive={dictation.active} microphoneId={state.settings.microphoneId} onRecorderActivity={setRecorderActive}
      beforeReadBack={() => { if (micOn) return false; sound.stop(); return true; }}/>;
    return null;
  };
  const phoneConnected = Boolean(pairing.connected);
  const notices = campusNotices(state.campus, today);
  const dismissNotice = id => update(previous => {
    const campus = campusOf(previous);
    return { ...previous, campus: { ...campus, dismissed: [...campus.dismissed, id].slice(-500) } };
  });
  overlayAction.current = ({ action, value }) => {
    switch (action) {
      case 'open-app': openApp(value); break;
      case 'open-draft': if (stateRef.current.drafts.some(draft => draft.id === value)) openDraft(value); break;
      case 'power': runPower(value); break;
      case 'setting': settings(value.key, value.value); break;
      case 'camera': media.setEnabled(!media.enabled); break;
      case 'stop-mic': stopMic(); break;
      case 'stop-sound': sound.stop(); break;
      case 'focus-lock': void toggleFocusLock(); break;
      case 'settings-page': openSettings(value); break;
      case 'cirrus': setPopup(null); setCirrus(value => !value); break;
      case 'dismiss-notice': dismissNotice(value); break;
    }
  };
  useEffect(() => {
    const desktop = globalThis.stillvoiceDesktop;
    if (!desktop?.overlayActive) return;
    let current = true;
    let received = false;
    const stopStatus = desktop.onOverlayActive(active => {
      received = true;
      setOverlayActive(active);
    });
    const stopAction = desktop.onOverlayWorkspaceAction(value => overlayAction.current?.(value));
    void desktop.overlayActive().then(active => {
      if (current && !received) setOverlayActive(active);
    }).catch(() => {});
    return () => { current = false; stopStatus(); stopAction(); };
  }, []);
  useEffect(() => {
    if (overlayActive) globalThis.stillvoiceDesktop.publishOverlay({
      app, preferences, desktopOptions: { clockVisible: desktopOptions.clockVisible, compactBar: desktopOptions.compactBar,
        pinLabels: desktopOptions.pinLabels }, focus: state.focus,
      drafts: state.drafts.slice(0, 200).map(draft => ({ id: draft.id, title: draft.title })),
      notices: notices.slice(0, 100), volume: state.settings.volume, quiet: appearance.quiet,
      cameraLive: media.status === 'live', cameraEnabled: media.enabled, micOn, phoneConnected,
      soundActive: sound.active, focusLocked,
    });
  });
  const contextItems = contextMenu?.kind === 'taskbar' ? [
    { label: 'Taskbar settings', icon: Settings2, action: () => openSettings('taskbar-settings') },
    { label: preferences.barLayout === 'centered' ? 'Align left' : 'Align center', icon: Monitor,
      action: () => settings('barLayout', preferences.barLayout === 'centered' ? 'left' : 'centered') },
    { label: preferences.barMotion ? 'Turn off taskbar animation' : 'Turn on taskbar animation', icon: Timer,
      action: () => settings('barMotion', !preferences.barMotion) },
    { label: desktopOptions.clockVisible ? 'Hide date and time' : 'Show date and time', icon: Clock3,
      action: () => settings('clockVisible', !desktopOptions.clockVisible) },
  ] : [
    { label: 'Refresh', icon: RotateCcw, action: () => runPower('refresh') },
    { label: 'Personalize', icon: Image, action: () => openSettings('personalization-settings') },
    { label: 'Display settings', icon: Monitor, action: () => {
      const desktop = globalThis.stillvoiceDesktop;
      if (desktop?.systemSettings) void desktop.systemSettings('display').then(opened => { if (!opened) setPopup('quick'); }).catch(() => setPopup('quick'));
      else setPopup('quick');
    } },
    { label: appearance.quiet ? 'Exit Quiet View' : 'Quiet View', icon: Flower2, action: () => settings('quiet', !appearance.quiet) },
  ];
  const background = desktopOptions.wallpaper === 'custom' && !wallpaper.url ? 'lake' : desktopOptions.wallpaper;
  return <>
  <div data-session-mood={mode} data-wallpaper={background} data-wallpaper-fit={desktopOptions.wallpaperPosition}
    data-accent={desktopOptions.accent} inert={power !== 'awake'}
    style={{ '--desktop-dim': (100 - preferences.brightness) / 100,
      '--wallpaper-image': wallpaper.url ? `url("${wallpaper.url}")` : undefined }}
    className={'desktop' + (desktopOptions.compactBar ? ' compact-bar' : '') + (!desktopOptions.pinLabels ? ' icon-pins' : '')
      + (appearance.quiet ? ' quiet' : '') + (appearance.largeText ? ' large-text' : '') + (appearance.reducedMotion ? ' reduce-motion' : '')}>
    {overlayActive && <button className="button overlay-keyboard-quick" onClick={() => setPopup('quick')}>{t('Quick settings')}</button>}
    {focusLocked && <div className="focus-ribbon"><span><LockKeyhole size={16}/> {t('Focus Lock')} <kbd>Ctrl + \</kbd></span>
      <button className="button" data-gesture onClick={toggleFocusLock}>{t('Exit Focus Lock')}</button></div>}
    <main className={'desk-area' + (cirrus ? ' has-cirrus' : '')} aria-label={t('Desktop')}
      tabIndex={0} onContextMenu={event => showContext(event, 'desktop')} onKeyDown={event => contextKey(event, 'desktop')}>
      {open && <section className={'app-window window-' + app + (maximized ? ' maximized' : '')} aria-label={t(open.name) + ' ' + t('window')}
        onPlayCapture={event => { if (event.target.tagName === 'AUDIO') sound.stop(); }}>
        <header className="caption"><AppIcon id={app} size={19}/><span>{t(open.name)}</span>
          <div className="window-controls">
            {media.inputEnabled && <>
              <button title="Scroll page up" aria-label="Scroll page up" onClick={event => scrollWindow(event, -1)} data-gesture><ChevronUp size={18}/></button>
              <button title="Scroll page down" aria-label="Scroll page down" onClick={event => scrollWindow(event, 1)} data-gesture><ChevronDown size={18}/></button>
            </>}
            <button title="Minimize" aria-label="Minimize" onClick={() => openApp(null)} data-gesture><Minus size={16}/></button>
            <button title={maximized ? 'Restore window' : 'Maximize window'} aria-label={maximized ? 'Restore window' : 'Maximize window'} onClick={() => setMaximized(!maximized)} data-gesture><Square size={14}/></button>
            <button title="Close window" aria-label="Close window" onClick={() => { setMaximized(false); openApp(null); }} data-gesture><X size={18}/></button></div>
        </header>
        <Suspense fallback={<div className="app-page soft" role="status">Opening {open.name}…</div>}>{appContent()}</Suspense>
      </section>}
      {cirrus && <Cirrus draft={currentDraft} state={state} close={() => setCirrus(false)} onRequest={ask} request={cirrusMessage} proposal={proposal} apply={applyProposal} t={t}/>}
    </main>
    {popup && <button className="close-layer" aria-label="Close menu" onClick={() => setPopup(null)}/>}
    {popup === 'start' && <StartMenu openApp={openApp} state={state} onDraft={openDraft} runPower={runPower} t={t}/>}
    {popup === 'notices' && <Notifications notices={notices} quiet={preferences.dnd} openApp={openApp} t={t} formatDate={formatDate}
      dismiss={dismissNotice}/>}
    {popup === 'quick' && <section className="flyout quick-panel" aria-label={t('Quick settings')}>
      <h2>{t('Quick settings')}</h2>
      {overlayActive && <SwitchToWindows disconnect={() => globalThis.stillvoiceDesktop.overlayAction('disconnect')} t={t}/>}
      <DisplayControls preferences={preferences} volume={state.settings.volume} settings={settings} t={t}/>
      <button className="button" data-gesture onClick={() => openApp('modes')}><Compass size={18}/> {t('Modes')}</button>
      <button className="button" data-gesture onClick={toggleFocusLock}><LockKeyhole size={18}/> {t(focusLocked ? 'Exit Focus Lock' : 'Enter Focus Lock')}</button>
      <button className="button" data-gesture onClick={() => media.setEnabled(!media.enabled)}><CameraIcon size={19}/> {t(media.enabled ? 'Turn camera off' : 'Turn camera on')}</button>
      {micOn ? <button className="button" data-gesture onClick={stopMic}><Mic size={19}/> {t('Stop microphone')}</button>
        : <button className="button" data-gesture onClick={() => openApp('write')}><Mic size={19}/> {t('Mic off · open dictation')}</button>}
      <button className="button" data-gesture onClick={() => openApp('connect')}><MonitorSmartphone size={19}/> {t(phoneConnected ? 'Phone connected' : 'Pair a phone')}</button>
      <button className="button" data-gesture aria-pressed={appearance.quiet} onClick={() => settings('quiet', !appearance.quiet)}>{t('Quiet View')}</button>
      <button className="button" data-gesture aria-pressed={preferences.dnd} onClick={() => settings('dnd', !preferences.dnd)}>{t('Do not disturb')}</button>
      <LanguagePicker value={preferences.language} change={value => settings('language', value)} t={t}/>
      {sound.active && <button className="button" data-gesture onClick={sound.stop}>{t('Stop playback')}</button>}
      <button className="button" data-gesture onClick={() => openSettings('personalization-settings')}><Image size={18}/> {t('Personalize')}</button>
      <button className="button" data-gesture onClick={() => openSettings('taskbar-settings')}><Settings2 size={18}/> {t('Taskbar settings')}</button>
      <button className="button" data-gesture onClick={() => openApp('settings')}><Settings2 size={18}/> {t('Settings')}</button>
    </section>}
    {(!overlayActive || media.air) && <nav className={'taskbar ' + (preferences.barLayout === 'centered' ? 'bar-centered ' : '') + (preferences.barMotion ? 'bar-motion' : '')}
      aria-label={t('Taskbar')} tabIndex={0} onContextMenu={event => showContext(event, 'taskbar')} onKeyDown={event => contextKey(event, 'taskbar')}>
      <div className="taskbar-start"><button aria-expanded={popup === 'start'} data-gesture onClick={() => setPopup(popup === 'start' ? null : 'start')}><Flower2 size={23}/><span>{t('Start')}</span></button>
        {preferences.pins.map(id => {
          const label = t(apps.find(item => item.id === id).name);
          return <button title={label} className={'pin' + (app === id ? ' is-current' : '')} key={id} data-gesture aria-current={app === id ? 'page' : undefined} onClick={() => openApp(id)}><AppIcon id={id}/><span>{label}</span></button>;
        })}</div>
      {(state.focus.status === 'running' || state.focus.status === 'paused') && <button className="tray-timer" data-gesture onClick={() => openApp('focus')} aria-label="Open running focus session"><Timer size={18}/>{timeLabel(remainingMs(state.focus, now), state.focus.mode === 'stopwatch')}</button>}
      <div className="taskbar-end"><button data-gesture aria-expanded={cirrus} onClick={() => { setPopup(null); setCirrus(!cirrus); }}><Cloud size={22}/><span>Cirrus</span></button>
        <button className="quick-button" data-gesture aria-expanded={popup === 'quick'} onClick={() => setPopup(popup === 'quick' ? null : 'quick')}><Settings2 size={22}/><span>{t('Quick settings')}</span></button>
        <DateTray expanded={popup === 'notices'} toggle={() => setPopup(popup === 'notices' ? null : 'notices')}
          notices={notices} quiet={preferences.dnd} t={t} formatDate={formatDate} clockVisible={desktopOptions.clockVisible}/>
        {(media.status === 'live' || micOn) && <button className="live-device" data-gesture onClick={() => setPopup('quick')}>{[media.status === 'live' && 'Camera on', micOn && 'Mic on'].filter(Boolean).join(' · ')}</button>}
      </div>
    </nav>}
    {contextMenu && <ContextMenu menu={contextMenu} items={contextItems} close={() => setContextMenu(null)} t={t}/>}
    <DirectionPad media={media} command={runDirection} practice={app === 'guide'} t={t}/>
    {preferences.brightness < 100 && <div className="brightness-layer" aria-hidden="true"/>}
  </div>
  {power !== 'awake' && <PowerScreen power={power} wake={wakePower} t={t} formatDate={formatDate}/>}
  </>;
}

function playAlarm(volume) {
  const Audio = globalThis.AudioContext;
  if (!Audio || !volume) return;
  try {
    const audio = new Audio();
    audio.resume().then(() => {
      const start = audio.currentTime;
      [740, 880, 740].forEach((frequency, index) => {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        const time = start + index * 0.2;
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0, time);
        gain.gain.linearRampToValueAtTime(0.13 * volume, time + 0.025);
        gain.gain.linearRampToValueAtTime(0, time + 0.16);
        tone.connect(gain).connect(audio.destination);
        tone.start(time);
        tone.stop(time + 0.17);
        if (index === 2) tone.onended = () => { void audio.close(); };
      });
    }).catch(() => { void audio.close(); });
  } catch { /* The notification remains available without a sound device. */ }
}
