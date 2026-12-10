import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines, Camera as CameraIcon, Check, ChevronDown, ChevronRight, ChevronUp, Clock3, Feather,
  FileText, Flower2, Maximize, Mic, Minus, MonitorSmartphone,
  Compass, Image, LockKeyhole, Monitor, RotateCcw, Search, Settings2, Square, Timer, X,
} from 'lucide-react';
import { apps, createInitialState, draftOf, editDocument, focusAction, makeStudyTask, newDraft, normalizeState, nowDate, remainingMs, timeLabel } from './core/workspace.mjs';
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
import { createInputRouter } from './core/input-router.mjs';
import { voiceCommand } from './core/voice-commands.mjs';
import { viewVoiceActions } from './core/voice-navigation.mjs';
import { applyDraftBookmark, draftBookmark, journalSubjectNamed } from './core/journal.mjs';
import { citationOf, createCitedItem, readerSourceFor } from './core/citation.mjs';
import { activeRecovery, profileAddress, workspaceKey } from './core/profile-scope.mjs';
import { useJournal } from './tools/useJournal.js';
import { findRecord } from './tools/tool-shared.js';
import { createMicrophoneLease } from './voice/microphone-lease.mjs';
import { useVoiceInput } from './voice/useVoiceInput.js';
import { NumberedNavigation, useNumberedNavigation } from './voice/NumberedNavigation.jsx';
import { useCamera } from './camera/useCamera.js';
import { useAffectChecker } from './affect/useAffectChecker.js';
import MicrophonePicker from './voice/MicrophonePicker.jsx';
import { usePrivateCheckIn } from './support/usePrivateCheckIn.js';
import PrivateCheckIn from './support/PrivateCheckIn.jsx';
import { version } from '../package.json';
import GestureKeyboard from './camera/GestureKeyboard.jsx';
import TypingPractice from './camera/TypingPractice.jsx';
import VisualCalibration from './camera/VisualCalibration.jsx';
import { Connect, usePairing } from './connect/index.jsx';
import { StudyBridgeControls } from './connect/StudyBridge.jsx';
import { useStudyBridge } from './connect/useStudyBridge.jsx';
import CompanionDock, { CompanionSettings } from './companion/Companion.jsx';
import StuckHelp from './companion/stuck/StuckHelp.jsx';
import CalmKit, { CalmSettings } from './companion/calm/CalmKit.jsx';
import PcPanel from './companion/pc/PcPanel.jsx';
import { enterLowStim, exitLowStim, holdBridge } from './companion/calm/session.mjs';
import { companionCall } from './companion/client.js';
import { emitStuck } from './companion/stuck/events.mjs';
import { tenMinuteFocus } from './companion/stuck/detector.mjs';
import { starterPhrases } from './core/accessible-typing.mjs';
import { DEFAULT_DWELL_MS, DWELL_TIMES } from './camera/controls.mjs';
import { AppIcon, PaperMark, paperPins } from './PaperIcons.jsx';
import WorkspaceHome from './WorkspaceHome.jsx';
import './campus.css';
import './desktop-controls.css';

const Camera = lazy(() => import('./camera/Camera.jsx'));
const AffectChecker = lazy(() => import('./affect/AffectChecker.jsx'));
const Tools = lazy(() => import('./tools/Tools.jsx'));
const Campus = lazy(() => import('./Campus.jsx'));
const WorkspaceBackup = lazy(() => import('./tools/WorkspaceBackup.jsx'));
const STORE_KEY = workspaceKey(activeRecovery?.id);
const tools = new Set(['files', 'reader', 'calculator', 'recorder', 'flashcards', 'whiteboard', 'lab', 'terminal', 'journal']);
const campusApps = new Set(['clock', 'roster', 'attendance', 'assignments', 'timetable', 'grades', 'notices', 'resources']);
const studioApps = new Set(['modes', 'reset', 'guide', 'about']);

function initial() {
  try {
    return normalizeState(JSON.parse(localStorage.getItem(STORE_KEY)));
  } catch {
    return createInitialState();
  }
}

function scrollPanel(panel, direction) {
  if (!panel) return false;
  const before = panel.scrollTop;
  panel.scrollBy({ top: direction * Math.max(100, panel.clientHeight * 0.66), behavior: 'instant' });
  return panel.scrollTop !== before;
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

function StartMenu({ openApp, state, onDraft, runPower, t }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('pinned');
  const filter = query.trim().toLowerCase();
  const entries = apps.filter(app => filter
    ? (t(app.name) + ' ' + app.name + ' ' + app.description).toLowerCase().includes(filter)
    : group === 'all' || (group === 'pinned' ? paperPins.includes(app.id) : app.group === group));
  const priority = ['flashcards', 'whiteboard', 'lab', 'study', 'write', 'reader'];
  if (group === 'study' && !filter) entries.sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id));
  if (group === 'pinned' && !filter) entries.sort((a, b) => paperPins.indexOf(a.id) - paperPins.indexOf(b.id));
  const drafts = filter ? state.drafts.filter(draft => draft.title.toLowerCase().includes(filter))
    : group === 'pinned' ? [...state.drafts].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, 3) : [];
  return <section className="flyout start-menu" aria-label="Start menu">
    <h2 className="launcher-title">{t('Start')}</h2>
    <label className="start-search"><Search size={18}/><input autoFocus placeholder={t('Search apps or drafts')} aria-label={t('Search apps or drafts')} value={query} onChange={e => setQuery(e.target.value)}/></label>
    <div className="segmented launcher-tabs">{[['pinned', 'Pinned'], ['study', 'Study tools'], ['school', 'School tools'], ['all', 'All apps']].map(([id, name]) =>
      <button key={id} data-gesture aria-pressed={group === id} onClick={() => setGroup(id)}>{t(name)}</button>)}</div>
    {group === 'pinned' && !filter && <h3 className="launcher-section-title">{t('Pinned')}</h3>}
    <div className="start-grid">{entries.map(app => <button type="button" data-voice-nav={'start:' + app.id} key={app.id} title={app.description} onClick={() => openApp(app.id)} data-gesture>
      <AppIcon id={app.id} size={40}/><span>{t(app.name)}</span>
    </button>)}</div>
    {drafts.length > 0 && <h3 className="launcher-section-title">{t(filter ? 'Drafts' : 'Recent')}</h3>}
    {drafts.map(draft => <button type="button" data-voice-nav={'start-draft:' + draft.id} className="button draft-result" key={draft.id} data-gesture onClick={() => onDraft(draft.id)}><FileText size={17}/>{draft.title}<ChevronRight size={16}/></button>)}
    {!entries.length && !drafts.length && <p className="soft">No matches.</p>}
      <PowerChoices run={runPower} t={t}/>
  </section>;
}

function Quill({ state, draft, close, onRequest, request, proposal, apply, t }) {
  const [command, setCommand] = useState('');
  return <aside className="assistant-panel" aria-label={t('Quill companion')}>
    <div className="assistant-heading"><Feather size={22} aria-hidden="true"/><strong>Quill</strong><button className="button icon-button" data-gesture aria-label={t('Close Quill')} onClick={close}><X size={19}/></button></div>
    <small>{t('Ready offline')}</small>
    <div className="assistant-actions">{['Help me plan', 'Read this back', 'Take a break', 'Show my deadlines', 'Open attendance'].map(action => <button className="button" data-gesture key={action} onClick={() => onRequest(action)}>{t(action)}</button>)}</div>
    <form className="inside-form" onSubmit={event => { event.preventDefault(); if (command.trim()) { onRequest(command); setCommand(''); } }}><label>{t('Ask Quill')}<input maxLength={180} value={command} onChange={e => setCommand(e.target.value)} placeholder={t('Open Reader')}/></label><button className="button primary" data-gesture>{t('Send')}</button></form>
    {request && <p className="assistant-note" role="status">{request}</p>}
    {proposal?.type === 'task' && <div className="proposal"><ul>{proposal.steps.map(step => <li key={step}>{step}</li>)}</ul><button className="button" data-gesture onClick={apply}>Add to assignment</button></div>}
    {proposal?.type === 'edit' && <div className="proposal"><p><strong>Before</strong> {proposal.before}</p><p><strong>After</strong> {proposal.after}</p><button className="button primary" data-gesture onClick={apply}>Apply to draft</button></div>}
    {proposal?.type === 'card' && <div className="proposal"><p><strong>Prompt</strong> {proposal.front}</p><p><strong>Answer</strong> {proposal.back}</p><button className="button primary" data-gesture onClick={apply}>Save to Flashcards</button></div>}
    <small>{draft ? 'Try “Tidy selected text”.' : state.tasks.length ? 'Try “Start a 25 minute focus session”.' : 'Try “Open Study”.'}</small>
  </aside>;
}

export default function App({ mood }) {
  const [state, setState] = useState(initial);
  const journal = useJournal();
  const activeSubject = journal.data?.subjects.find(subject => subject.id === journal.data.activeSubjectId);
  const [overlayActive, setOverlayActive] = useState(false);
  const overlayAction = useRef(null);
  const stateRef = useRef(state);
  const [startup] = useState(() => bootProfile(mood, state.resumeApp));
  const [mode, setMode] = useState(startup.mood);
  const [focusLocked, setFocusLocked] = useState(false);
  const [lowStim, setLowStim] = useState(null);
  const [calmView, setCalmView] = useState(null);
  const [pcOpen, setPcOpen] = useState(false);
  const bridgeQueue = useRef([]);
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
  const [runningApps, setRunningApps] = useState(() => startup.app ? [startup.app] : []);
  const [closedApps, setClosedApps] = useState([]);
  const appRef = useRef(app);
  const runningRef = useRef(runningApps);
  const desktopRoot = useRef(null);
  const appPanel = useRef(null);
  const explorerFolder = useRef(null);
  const tray = useRef(null);
  const appHistory = useRef([]);
  const navigationRevision = useRef(0);
  const [assignmentTarget, setAssignmentTarget] = useState(null);
  const [passageStatus, setPassageStatus] = useState('');
  const terminalOrigin = useRef('study');
  const [popup, setPopup] = useState(null);
  const [power, setPower] = useState('awake');
  const [contextMenu, setContextMenu] = useState(null);
  const [settingsTarget, setSettingsTarget] = useState(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [recorderActive, setRecorderActive] = useState(false);
  const [terminalMic, setTerminalMic] = useState(false);
  const [numberFollowUp, setNumberFollowUp] = useState(null);
  const [microphoneLease] = useState(createMicrophoneLease);
  const [assistantMessage, setAssistantMessage] = useState('');
  const [proposal, setProposal] = useState(null);
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));
  const [today, setToday] = useState(nowDate);
  const breakOrigin = useRef(startup.app === 'stillvoice' ? state.resumeApp : state.breakOrigin || 'study');
  const media = useCamera([app, power, popup, assistantOpen, focusLocked, Boolean(contextMenu), state.activeDraftId].join('|'),
    state.settings.motionDwell, state.settings.cameraId, value => settings('cameraId', value));
  const cancelVisualCalibration = media.visual.cancel;
  useEffect(() => cancelVisualCalibration, [app, power, cancelVisualCalibration]);
  const sound = useSound(state.settings.volume);
  const now = useSnapshotClock(state.focus.status === 'running');
  useEffect(() => {
    const bar = tray.current;
    const desktop = desktopRoot.current;
    if (!desktop || !bar) return;
    const updateInset = () => desktop.style.setProperty('--shell-bar-inset', bar.offsetHeight + 'px');
    const observer = new ResizeObserver(updateInset);
    updateInset();
    observer.observe(bar);
    return () => {
      observer.disconnect();
      desktop.style.removeProperty('--shell-bar-inset');
    };
  }, [overlayActive, media.air]);
  const update = useCallback((next, requireSave = false) => {
    const value = typeof next === 'function' ? next(stateRef.current) : next;
    if (value !== stateRef.current) {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(value)); setSaveFailed(false); }
      catch {
        setSaveFailed(true);
        if (requireSave) throw new Error('Local storage is full or unavailable. Keep this passage open and try again.');
      }
      stateRef.current = value;
      setState(value);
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
    if (media.trackingSignal === 'slow') emitStuck('slow', appRef.current || 'workspace', 'start');
    else if (media.trackingSignal) emitStuck('slow', appRef.current || 'workspace', 'end');
  }, [media.trackingSignal]);
  useEffect(() => {
    return globalThis.stillvoiceDesktop?.onScreenLock?.(() => {
      dispatchEvent(new Event('stillvoice:hands-off'));
      dispatchEvent(new Event('stillvoice:calm-stop'));
    });
  }, []);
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
  const edit = action => {
    const result = update(previous => editDocument(previous, action));
    if (appRef.current === 'write') {
      const kind = action?.type === 'undo' ? 'undo' : action?.type === 'backspace' ? 'delete'
        : ['insert', 'space', 'replace', 'replace-range'].includes(action?.type) ? 'insert' : null;
      if (kind) emitStuck(kind, 'write');
    }
    return result;
  };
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
  const numberScope = JSON.stringify([power, app, popup === 'quick' ? null : popup, assistantOpen, focusLocked,
    maximized, currentDraft?.id, activeSubject?.id, Boolean(contextMenu), locale.id]);
  const numbers = useNumberedNavigation(numberScope, desktopRoot);
  const voiceScope = JSON.stringify([numberScope, popup]);
  const voiceContext = useRef({ scope: '', viewVersion: 0 });
  if (voiceContext.current.scope !== voiceScope) {
    voiceContext.current = { scope: voiceScope, viewVersion: voiceContext.current.viewVersion + 1 };
  }
  const dispatchVoice = useRef(null);
  dispatchVoice.current = applyVoiceAction;
  const [inputRouter] = useState(() => createInputRouter({
    getTarget: () => {
      if (document.hidden || !document.hasFocus()) return null;
      const draft = appRef.current === 'write' ? draftOf(stateRef.current) : null;
      return {
        viewId: appRef.current, viewVersion: voiceContext.current.viewVersion, numberGeneration: numbers.navigation.generation,
        draftId: draft?.id, revision: draft?.revision, start: draft?.selectionStart, end: draft?.selectionEnd,
      };
    },
    dispatch: action => dispatchVoice.current(action),
  }));
  const affectVoice = useRef(false);
  const voice = useVoiceInput({
    router: inputRouter, scope: voiceScope, microphoneId: state.settings.microphoneId, microphoneLease,
    canStart: () => power === 'awake' && !recorderActive && !dictation.active && !affectVoice.current,
    canHear: () => power === 'awake' && !document.hidden && document.hasFocus() &&
      !document.activeElement?.matches('input[type="password"]') && !sound.active &&
      !globalThis.speechSynthesis?.speaking && !globalThis.speechSynthesis?.pending &&
      [...document.querySelectorAll('audio')].every(player => player.paused || player.ended),
    beforeCapture: () => {
      sound.stop();
      document.querySelectorAll('audio').forEach(player => player.pause());
    },
  });
  useEffect(() => {
    if (numberFollowUp === null || voice.busy) return;
    setNumberFollowUp(null);
    void voice.startSelection(() => numberFollowUp === numbers.navigation.generation);
  }, [numberFollowUp, numbers.navigation, voice.busy, voice.startSelection]);
  const dictation = useDictation({
    stopAudio: sound.stop, edit, getDraft: () => draftOf(stateRef.current),
    recorderActive, microphoneId: state.settings.microphoneId, microphoneLease,
  });
  const privateCheckIn = usePrivateCheckIn({
    app, timer: state.focus, clock: now, awake: power === 'awake', locked: focusLocked,
    blocked: Boolean(popup || contextMenu || assistantOpen || media.visual.view),
    quiet: Boolean(appearance.quiet || preferences.dnd),
    voiceActive: Boolean(dictation.active || voice.busy),
    draftId: state.activeDraftId,
  });
  const affect = useAffectChecker({
    media, app, awake: power === 'awake', locked: focusLocked,
    microphoneId: state.settings.microphoneId, microphoneLease,
    recoveryId: activeRecovery?.id,
  });
  affectVoice.current = affect.toggles.voiceTone && !affect.voiceBlocked;
  const micOn = dictation.active || recorderActive || terminalMic || voice.micOn || (affect.toggles.voiceTone && !affect.voiceBlocked);
  function stopMic() {
    if (voice.busy) voice.cancel();
    else if (dictation.active) dictation.stop();
    else if (recorderActive || terminalMic) globalThis.dispatchEvent(new Event('stillvoice:stop-microphone'));
    else if (affect.toggles.voiceTone) affect.setToggle('voiceTone', false);
    else dictation.discard();
  }
  function runPower(mode) {
    if (power !== 'awake') return;
    setPopup(null);
    setContextMenu(null);
    voice.cancel();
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
    if (action === 'right') { setPopup(null); setAssistantOpen(current => !current); }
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
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        dispatchEvent(new Event('stillvoice:stuck-self'));
        return;
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'q') {
        event.preventDefault();
        dispatchEvent(new Event('stillvoice:too-much'));
        return;
      }
      if (event.ctrlKey && event.altKey && event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        dispatchEvent(new Event('stillvoice:hands-off'));
        return;
      }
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
  function openApp(id, recordHistory = true) {
    if (id && !apps.some(item => item.id === id)) return;
    const previousApp = appRef.current;
    if (recordHistory && id !== appRef.current) {
      const history = appHistory.current;
      history.push(appRef.current);
      if (history.length > 20) history.shift();
    }
    navigationRevision.current += 1;
    setPassageStatus('');
    if (id !== 'assignments') setAssignmentTarget(null);
    if (id === 'terminal' && appRef.current !== 'terminal') terminalOrigin.current = appRef.current || 'study';
    if ((id === 'write' || id === 'typing') && media.air) media.setAir(false);
    if (appRef.current === 'write' && id !== 'write') dictation.discard();
    if (appRef.current === 'recorder' && id !== 'recorder' && recorderActive) stopMic();
    appRef.current = id;
    setApp(id);
    if (id) {
      setClosedApps(closed => closed.filter(item => item !== id));
      const next = runningRef.current.includes(id) ? runningRef.current : [...runningRef.current, id].slice(-8);
      runningRef.current = next;
      setRunningApps(next);
    }
    setPopup(null);
    if (id && id !== 'stillvoice') update(previous => previous.resumeApp === id ? previous : { ...previous, resumeApp: id });
    if (id && id !== previousApp) emitStuck(id === 'stillvoice' ? 'reset' : 'switch', id);
  }
  function closeRunning(id = appRef.current) {
    if (!id) return;
    const next = runningRef.current.filter(item => item !== id);
    runningRef.current = next;
    setRunningApps(next);
    setClosedApps(closed => closed.includes(id) ? closed : [...closed, id]);
    if (appRef.current !== id) return;
    setMaximized(false);
    openApp(next.at(-1) ?? null, false);
  }
  function returnFromTerminal() {
    openApp(terminalOrigin.current);
  }
  function selectDraft(id) {
    update(previous => previous.drafts.some(draft => draft.id === id) ? { ...previous, activeDraftId: id } : previous);
  }
  function openDraft(id) { selectDraft(id); openApp('write'); }
  function makeDraft() {
    const next = update(previous => newDraft(previous));
    if (activeSubject) void saveDraftToJournal(draftOf(next)).catch(() => {});
    openApp('write');
  }
  function saveToJournal(entry, subjectId = activeSubject?.id) {
    if (!subjectId) return Promise.reject(new Error('Choose a subject in Journal first.'));
    return journal.dispatch({ type: 'save-entry', entry: { ...entry, subjectId } });
  }
  function saveDraftToJournal(draft) {
    return saveToJournal({ kind: 'draft', targetId: draft.id, title: draft.title, bookmark: draftBookmark(draft) });
  }
  async function openReading(value) {
    const citation = citationOf(value);
    if (!citation) return false;
    const navigation = navigationRevision.current;
    const source = citation.type === 'file' ? await findRecord('documents', citation.id)
      : stateRef.current.drafts.find(draft => draft.id === citation.id);
    if (!source || navigation !== navigationRevision.current) return false;
    const readerSource = readerSourceFor(citation, source.revision);
    update(previous => ({ ...previous, tools: { ...previous.tools, readerSource } }));
    openApp('reader');
    return true;
  }
  async function saveReadingPassage(input) {
    const citation = citationOf(input.citation);
    const selection = stateRef.current.tools?.readerSource;
    const navigation = navigationRevision.current;
    if (!citation || appRef.current !== 'reader' || selection?.id !== citation.id || selection.type !== citation.type) {
      throw new Error('Open the original passage again before saving.');
    }
    const source = citation.type === 'file' ? await findRecord('documents', citation.id)
      : stateRef.current.drafts.find(draft => draft.id === citation.id && draft.revision === citation.revision);
    if (!source || navigation !== navigationRevision.current || stateRef.current.tools?.readerSource !== selection) {
      throw new Error('The reading changed. Review the current passage before saving.');
    }
    const result = update(previous => createCitedItem(previous, input), true);
    const isNote = input.kind === 'note';
    let notice = isNote ? 'Note saved.' : 'Flashcard saved.';
    if (activeSubject) {
      const item = isNote ? draftOf(result) : result.tools.cards.find(card => card.id === result.tools.activeCardId);
      try {
        await saveToJournal({ kind: isNote ? 'draft' : 'card', targetId: item.id, title: isNote ? item.title : item.front });
      } catch {
        notice += ' You can link it to a subject from Journal.';
      }
    }
    if (navigation === navigationRevision.current) {
      openApp(isNote ? 'write' : 'flashcards');
      setPassageStatus(notice);
    }
  }
  function recordAssignmentStatus(assignment) {
    if (!assignment || !journal.data) return;
    const subjectIds = new Set(journal.data.entries
      .filter(entry => entry.kind === 'assignment' && entry.targetId === assignment.id)
      .map(entry => entry.subjectId));
    const matching = journalSubjectNamed(journal.data, assignment.subject);
    if (matching) subjectIds.add(matching.id);
    const detail = { submitted: 'Submitted', reviewed: 'Reviewed', pending: 'Reopened' }[assignment.status];
    for (const subjectId of subjectIds) {
      void saveToJournal({ kind: 'assignment', targetId: assignment.id, title: assignment.title, detail }, subjectId).catch(() => {});
    }
  }
  async function resumeJournalEntry(entry) {
    if (entry.kind === 'draft') {
      const current = stateRef.current;
      const next = applyDraftBookmark(current, entry);
      if (next === current) return false;
      update(next);
      openApp('write');
      return true;
    }
    if (entry.kind === 'file') {
      return openReading({ type: 'file', id: entry.targetId, title: entry.title, page: entry.bookmark?.page });
    }
    if (entry.kind === 'card' && stateRef.current.tools?.cards?.some(item => item.id === entry.targetId)) {
      update(previous => ({ ...previous, tools: { ...previous.tools, activeCardId: entry.targetId } }));
      openApp('flashcards');
      return true;
    }
    if (entry.kind === 'lab' && stateRef.current.tools?.labEntries?.some(item => item.id === entry.targetId)) {
      update(previous => ({ ...previous, tools: { ...previous.tools, labSelected: entry.targetId } }));
      openApp('lab');
      return true;
    }
    if (entry.kind === 'assignment' && campusOf(stateRef.current).assignments.some(item => item.id === entry.targetId)) {
      setAssignmentTarget(entry.targetId);
      openApp('assignments');
      return true;
    }
    return false;
  }
  async function openSubjectTool(id, entries) {
    const navigation = navigationRevision.current;
    const kind = { write: 'draft', reader: 'file', lab: 'lab', assignments: 'assignment', flashcards: 'card' }[id];
    const linked = kind && entries.find(entry => entry.available && entry.kind === kind);
    if (linked && await resumeJournalEntry(linked)) return;
    if (navigation !== navigationRevision.current) return;
    if (id === 'write') makeDraft();
    else openApp(id);
  }
  async function openSubject(subject) {
    const navigation = navigationRevision.current;
    const saved = await journal.dispatch({ type: 'select-subject', id: subject.id });
    if (navigation !== navigationRevision.current) return;
    for (const entry of saved.entries) {
      if (entry.subjectId !== subject.id || entry.kind === 'focus') continue;
      if (await resumeJournalEntry(entry) || navigation !== navigationRevision.current) return;
    }
    openApp('journal');
  }
  function openWriteTask(task) {
    if (!task) { openApp('write'); return; }
    const liveTask = stateRef.current.tasks.find(item => item.id === task.id);
    if (liveTask?.draftId && stateRef.current.drafts.some(draft => draft.id === liveTask.draftId)) {
      openDraft(liveTask.draftId);
      return;
    }
    const started = update(previous => {
      const next = newDraft(previous, task.title);
      return { ...next, tasks: next.tasks.map(item => item.id === task.id ? { ...item, draftId: next.activeDraftId } : item) };
    });
    const subject = journal.data && journalSubjectNamed(journal.data, task.course);
    if (subject) {
      const draft = draftOf(started);
      void saveToJournal({ kind: 'draft', targetId: draft.id, title: draft.title, bookmark: draftBookmark(draft) }, subject.id).catch(() => {});
    }
    openApp('write');
  }
  function act(action, payload) {
    const before = stateRef.current.focus;
    const next = update(previous => {
      const focus = focusAction(previous.focus, action, Date.now(), payload);
      if (before.status === 'idle' && focus.status === 'running') {
        return { ...previous, focus: { ...focus, journalSubjectId: activeSubject?.id ?? null } };
      }
      return focus === previous.focus ? previous : { ...previous, focus };
    }).focus;
    if (before.status === 'running' && next.status === 'finished' && next.mode === 'pomodoro' &&
        next.phase === 'focus' && next.journalSubjectId) {
      void saveToJournal({
        kind: 'focus', targetId: String(before.deadline), title: 'Focus block finished',
        detail: Math.round(next.durationMs / 60000) + ' minutes',
      }, next.journalSubjectId).catch(() => {});
    }
  }
  function handleStuck(id, extra = {}) {
    if (id === 'starter') {
      edit({ type: 'insert', text: (starterPhrases[locale.id] || starterPhrases.en)[0] + ' ' });
      return { notice: 'A starter sentence was added.', undo: () => edit({ type: 'undo' }) };
    }
    if (id === 'smaller') {
      edit({ type: 'insert', text: 'Next, write one sentence. Then name the question. Then stop. ' });
      return { notice: 'Three small steps were added.', undo: () => edit({ type: 'undo' }) };
    }
    if (id === 'read' || id === 'aloud') {
      readDraft();
      return { notice: 'Reading aloud.' };
    }
    if (id === 'groups' || id === 'scan') {
      const previous = stateRef.current.settings.typingLayout;
      settings('typingLayout', id === 'scan' ? 'scan' : 'grouped');
      return { notice: id === 'scan' ? 'Switch scan is on.' : 'Large groups keyboard is on.', undo: () => settings('typingLayout', previous) };
    }
    if (id === 'dwell') {
      const previous = stateRef.current.settings.motionDwell;
      const current = DWELL_TIMES.includes(previous?.workspace) ? previous.workspace : DEFAULT_DWELL_MS;
      const next = DWELL_TIMES.find(value => value >= current + 200) || current;
      settings('motionDwell', { ...(previous || {}), workspace: next });
      return { notice: 'Dwell is now ' + next + ' ms.', undo: () => settings('motionDwell', previous || { workspace: DEFAULT_DWELL_MS }) };
    }
    if (id === 'recenter') {
      media.calibrate?.();
      return { notice: 'The pointer recenter ran.' };
    }
    if (id === 'focus10') {
      if (!tenMinuteFocus(stateRef.current.focus).start) return { notice: 'The focus timer is already running.' };
      act('configure', { focus: 10 });
      act('start');
      openApp('focus');
      emitStuck('focus', 'focus');
      return { notice: 'A 10-minute focus started.' };
    }
    if (id === 'pause') {
      dispatchEvent(new Event('stillvoice:too-much'));
      dispatchEvent(new CustomEvent('stillvoice:calm-open', { detail: 'breath' }));
      return { notice: 'A calm breath is open.' };
    }
    if (id === 'task') {
      const task = stateRef.current.tasks.find(item => item.id === extra.id);
      if (task) openWriteTask(task);
      return { notice: 'That task is open.' };
    }
    if (id === 'note') {
      const title = String(extra.text || 'A question to come back to').slice(0, 80);
      update(previous => ({ ...previous, tasks: [...previous.tasks, makeStudyTask({ title, course: 'Study' })] }));
      return { notice: 'Saved as a study note.', undo: () => update(previous => ({ ...previous, tasks: previous.tasks.slice(0, -1) })) };
    }
    if (id === 'ask') {
      void companionCall('brainAsk', { message: extra.message, appName: 'Companion' });
      return { notice: 'Sent only what was shown.' };
    }
    return { notice: 'Done.' };
  }
  function startFocus(taskId) {
    if (taskId) act('task', { taskId });
    if (stateRef.current.focus.status === 'idle') act('start');
    openApp('focus');
  }
  function applyViewVoiceAction(action) {
    if (power !== 'awake' || contextMenu) return 'Close the current menu to use voice navigation.';
    if (popup === 'quick') setPopup(null);
    switch (action.kind) {
      case 'show-numbers': {
        if (popup && popup !== 'start' && popup !== 'quick') return 'Close the current menu to show numbers.';
        const count = numbers.show(popup === 'start' ? '.start-menu' : null);
        if (count && action.source === 'voice') setNumberFollowUp(numbers.navigation.generation);
        return count ? 'Numbers are shown. Say “choose number” and a number.' : 'There are no numbered controls in this view.';
      }
      case 'hide-numbers':
        numbers.clear();
        return 'Numbers hidden.';
      case 'select-number':
        return numbers.activate(action.number, action.target?.numberGeneration ?? numbers.navigation.generation)
          ? 'Selected number ' + action.number + '.' : 'That number is unavailable. Say “show numbers” again.';
      case 'scroll': {
        if (popup && popup !== 'start' && popup !== 'quick') return 'Close the current menu to scroll the workspace.';
        const panel = popup === 'start' ? desktopRoot.current?.querySelector('.start-menu') : appPanel.current?.querySelector(':scope > .caption')?.nextElementSibling;
        const moved = scrollPanel(panel, action.direction);
        return moved ? (action.direction > 0 ? 'Scrolled down.' : 'Scrolled up.') : 'There is no more content in that direction.';
      }
      case 'reader-page': {
        if (appRef.current !== 'reader' || (popup && popup !== 'quick')) return 'Open a PDF in Reader to change pages.';
        const selector = action.direction > 0 ? '[data-reader-page="next"]' : '[data-reader-page="previous"]';
        const control = appPanel.current?.querySelector(selector);
        if (!control || control.disabled) return 'There is no PDF page in that direction.';
        numbers.clear();
        control.click();
        return action.direction > 0 ? 'Next page.' : 'Previous page.';
      }
      case 'go-back':
        if (popup && popup !== 'quick') setPopup(null);
        else if (assistantOpen) setAssistantOpen(false);
        else if (appHistory.current.length) openApp(appHistory.current.pop(), false);
        else return 'There is no previous workspace view.';
        return 'Returned to the previous view.';
      default: return 'This command is unavailable.';
    }
  }
  function applyVoiceAction(action) {
    if (viewVoiceActions.has(action.kind)) return applyViewVoiceAction(action);
    switch (action.kind) {
      case 'open-assistant':
        setPopup(null);
        setAssistantOpen(true);
        return t('Quill opened.');
      case 'open-app':
        openApp(action.appId);
        return apps.find(entry => entry.id === action.appId).name + ' opened.';
      case 'start-focus': {
        const focus = stateRef.current.focus;
        if (focus.status === 'idle' && action.minutes !== undefined) {
          update(previous => {
            const at = Date.now();
            const pomodoro = focusAction(previous.focus, 'set-mode', at, { mode: 'pomodoro' });
            const configured = focusAction(pomodoro, 'configure', at, { focus: action.minutes });
            return { ...previous, focus: { ...focusAction(configured, 'start', at), journalSubjectId: activeSubject?.id ?? null } };
          });
        }
        startFocus();
        return focus.status === 'idle' ? 'Focus timer started.' : 'Opened the existing focus session.';
      }
      case 'pause-focus':
      case 'resume-focus': {
        const pause = action.kind === 'pause-focus';
        const expected = pause ? 'running' : 'paused';
        if (stateRef.current.focus.status !== expected) return 'There is no ' + expected + ' focus session.';
        act(pause ? 'pause' : 'start');
        return pause ? 'Focus timer paused.' : 'Focus timer resumed.';
      }
      case 'take-break': takeBreak(); return 'Your place is saved. Choose a StillVoice break.';
      case 'too-much':
        dispatchEvent(new Event('stillvoice:too-much'));
        return 'Low-stim is on.';
      case 'calm-stop':
        dispatchEvent(new Event('stillvoice:calm-stop'));
        return 'Stopping.';
      case 'pc':
        setPcOpen(true);
        return 'PC help is open. Nothing runs until you confirm.';
      case 'stuck':
        dispatchEvent(new Event('stillvoice:stuck-self'));
        return 'A hand is here if you want it.';
      case 'resume-workspace': resume(); return 'Workspace restored.';
      case 'resume-subject': {
        const subject = journal.data && journalSubjectNamed(journal.data, action.subject);
        if (!subject) return 'There is no saved subject with that name.';
        void openSubject(subject).catch(() => openApp('journal'));
        return 'Opening ' + subject.name + '.';
      }
      case 'return-workspace':
        if (appRef.current === 'terminal') returnFromTerminal();
        else setPopup(null);
        return 'Workspace restored.';
      case 'read-draft': return readDraft() ? 'Reading the current draft.' : 'Open a draft with text and an installed voice for read-back.';
      case 'stop-audio': sound.stop(); return 'Playback stopped.';
      case 'undo-draft': {
        if (appRef.current !== 'write') return 'Open Write to undo a draft edit.';
        const previous = stateRef.current;
        return edit({ type: 'undo' }) === previous ? 'This draft has no edit to undo.' : 'Last draft edit undone.';
      }
      case 'start-dictation':
        if (appRef.current === 'terminal') {
          setPopup(null);
          globalThis.dispatchEvent(new Event('stillvoice:terminal-dictation'));
          return 'Opening command dictation in Terminal.';
        }
        if (appRef.current !== 'write') return 'Open Write to start dictation.';
        setPopup(null);
        void dictation.start();
        return 'Opening dictation in Write.';
      case 'insert-transcript':
        if (appRef.current !== 'write' || !dictation.transcript.trim()) return 'Open Write and review a dictated transcript first.';
        setPopup(null);
        return dictation.apply() ? 'Transcript inserted.' : 'The draft changed. Review the saved transcript in Write.';
      case 'discard-transcript':
        if (appRef.current !== 'write' || !dictation.transcript.trim()) return 'There is no transcript to discard.';
        dictation.discard();
        return 'Transcript discarded.';
      case 'pause-camera': media.setEnabled(false); return 'Camera paused.';
      case 'mute-mic': stopMic(); return 'Microphone stopped.';
      case 'change-volume': {
        const volume = Math.max(0, Math.min(1, stateRef.current.settings.volume + action.direction * 0.1));
        settings('volume', volume);
        return 'Workspace volume ' + Math.round(volume * 100) + '%.';
      }
      case 'large-text': settings('largeText', true); return 'Larger text is on.';
      default: return 'This command is unavailable.';
    }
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
  const study = useStudyBridge({
    state: () => stateRef.current,
    save: next => update(next, true),
    open: openApp,
    available: power === 'awake' && !focusLocked,
  });
  function onPairCommand(command, _snapshot, source) {
    if (power !== 'awake') return { ok: false, error: 'unavailable' };
    if (command.action === 'study') return study.send(command.payload, source)
      .then(result => ({ ok: result.ok, error: result.error, study: result, snapshot: snapshot() }));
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
  const pairing = usePairing({
    snapshot: snapshot(), onCommand: onPairCommand, onDisconnect: study.clear, studyView: study.viewFor,
  });
  async function switchProfile(id) {
    privateCheckIn.suppress();
    study.clear();
    try {
      await pairing.disconnect();
      location.assign(profileAddress(id));
    } catch {
      privateCheckIn.release();
    }
  }
  useEffect(() => {
    if (state.focus.status !== 'running' || state.focus.mode === 'stopwatch' || now < state.focus.deadline) return;
    act('tick');
  }, [now, state.focus.status, state.focus.mode, state.focus.deadline]);
  useEffect(() => {
    function escape(event) {
      if (event.key !== 'Escape') return;
      if (popup) setPopup(null);
      else if (numbers.targets.length) numbers.clear();
      else if (assistantOpen) setAssistantOpen(false);
    }
    globalThis.addEventListener('keydown', escape);
    return () => globalThis.removeEventListener('keydown', escape);
  }, [popup, assistantOpen, numbers.targets.length, numbers.clear]);
  useEffect(() => {
    function onKey(event) {
      if (event.key !== 'F6' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, .xterm, .terminal-viewport')) return;
      const stops = [...document.querySelectorAll('[data-workspace-control]')].filter(node => node instanceof HTMLElement && !node.hidden && node.getClientRects().length);
      if (!stops.length) return;
      event.preventDefault();
      const index = stops.indexOf(document.activeElement);
      const step = event.shiftKey ? -1 : 1;
      stops[(index + step + stops.length) % stops.length].focus({ preventScroll: true });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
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
      setAssistantMessage('Full screen is unavailable here. Your workspace is still open.');
      setAssistantOpen(true);
    }
  }
  function ask(command) {
    const shortcuts = ['Help me plan', 'Read this back', 'Take a break', 'Show my deadlines', 'Open attendance'];
    const value = (shortcuts.find(label => t(label).toLowerCase() === command.trim().toLowerCase()) ?? command.trim()).toLowerCase();
    setProposal(null);
    const action = voiceCommand(value);
    if (action && viewVoiceActions.has(action.kind)) {
      setAssistantMessage(applyViewVoiceAction(action));
      return;
    }
    if (/deadlines|due assignments|upcoming assignments/.test(value)) {
      const pending = campusOf(stateRef.current).assignments.filter(item => item.status === 'pending')
        .sort((a, b) => a.due.localeCompare(b.due)).slice(0, 3);
      setAssistantMessage(pending.length ? pending.map(item => item.title + ' · ' + item.due).join(' / ') : t('No pending assignments.'));
      openApp('assignments');
      return;
    }
    if (/make.*flashcard|create.*flashcard/.test(value)) {
      const draft = draftOf(stateRef.current);
      const back = draft?.body.slice(draft.selectionStart, draft.selectionEnd).trim() || '';
      if (!back) { setAssistantMessage('Select the passage you want on the back of the flashcard.'); return; }
      if (back.length > 1500) { setAssistantMessage('Select a shorter passage for this flashcard.'); return; }
      setProposal({ type: 'card', documentId: draft.id, revision: draft.revision, front: 'What should I remember from ' + draft.title + '?', back });
      setAssistantMessage('Review the draft card. You can edit it in Flashcards.');
      return;
    }
    if (/^(find|suggest|show|choose).*(poem|image|ambient|meditation|binaural)/.test(value)) {
      const item = ['poem', 'image', 'ambient', 'meditation', 'binaural'].find(tag => value.includes(tag));
      takeBreak();
      sound.select(item);
      setAssistantMessage('I opened that choice in StillVoice.');
      return;
    }
    if (/take a break|stillvoice break|quieter/.test(value)) {
      if (value.includes('quieter')) settings('quiet', true);
      else takeBreak();
      setAssistantMessage(value.includes('quieter') ? 'Quiet View is on.' : 'Your place is saved. Choose a StillVoice break.');
      return;
    }
    if (/read.*back|read selected/.test(value)) {
      setAssistantMessage(readDraft() ? 'Reading the selected text or current draft.' : 'Open a draft with text and use an installed voice for readback.');
      return;
    }
    if (/plan|checklist/.test(value)) {
      const task = stateRef.current.tasks.find(item => item.id === stateRef.current.focus.taskId) || stateRef.current.tasks.find(item => !item.completed);
      if (!task) { setAssistantMessage('Add an assignment in Study first.'); return; }
      setProposal({ type: 'task', id: task.id, steps: ['Identify the part you want to finish', 'Work through one small section', 'Read it back and check your answer'] });
      setAssistantMessage('A short plan for ' + task.title + '.');
      return;
    }
    if (/tidy|clean up/.test(value)) {
      const draft = draftOf(stateRef.current);
      const before = draft?.body.slice(draft.selectionStart, draft.selectionEnd) || '';
      if (!before) { setAssistantMessage('Select the text you want me to tidy.'); return; }
      const after = before.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;!?])/g, '$1').trim();
      if (before === after) { setAssistantMessage('The selected spacing already looks tidy.'); return; }
      setProposal({ type: 'edit', id: draft.id, revision: draft.revision, start: draft.selectionStart, end: draft.selectionEnd, before, after });
      setAssistantMessage('Review the proposed spacing changes.');
      return;
    }
    if (/start.*(focus|minute)/.test(value)) {
      const minutes = /\b(\d{1,3})\b/.exec(value)?.[1];
      if (minutes && stateRef.current.focus.status === 'idle') act('configure', { focus: minutes, minutes });
      startFocus();
      setAssistantMessage('Focus is open.');
      return;
    }
    if (value === 'resume') { resume(); setAssistantMessage('Workspace restored.'); return; }
    if (value.startsWith('open ')) {
      const entry = apps.find(item => [item.name, t(item.name)].some(name => name.toLowerCase() === value.slice(5).trim()));
      if (entry) { openApp(entry.id); setAssistantMessage(entry.name + ' opened.'); return; }
    }
    setAssistantMessage('Try opening an app, starting focus, planning an assignment, or tidying selected text.');
  }
  function applyProposal() {
    if (proposal?.type === 'task') {
      update(previous => ({ ...previous, tasks: previous.tasks.map(task => task.id === proposal.id
        ? { ...task, checklist: [...task.checklist, ...proposal.steps.filter(step => !task.checklist.some(item => (item.text || item) === step))] } : task) }));
      setAssistantMessage('Checklist added.');
    }
    if (proposal?.type === 'edit') {
      const draft = draftOf(stateRef.current);
      if (draft?.id !== proposal.id || draft.revision !== proposal.revision) setAssistantMessage('The draft changed. Request a new preview.');
      else {
        edit({ type: 'select', start: proposal.start, end: proposal.end });
        edit({ type: 'insert', text: proposal.after });
        setAssistantMessage('Spacing changed. Undo is available in Write.');
      }
    }
    if (proposal?.type === 'card') {
      const draft = draftOf(stateRef.current);
      if (draft?.id !== proposal.documentId || draft.revision !== proposal.revision) {
        setAssistantMessage('The draft changed. Request a new card.');
      } else if ((stateRef.current.tools.cards?.length || 0) >= 200) {
        setAssistantMessage('This deck is full. Export or remove a card first.');
      } else {
        const id = crypto.randomUUID();
        update(previous => ({
          ...previous, tools: {
            ...previous.tools, activeCardId: id,
            cards: [...(previous.tools.cards || []), { id, front: proposal.front, back: proposal.back }],
          },
        }));
        openApp('flashcards');
        setAssistantMessage('Card saved.');
      }
    }
    setProposal(null);
  }
  const open = apps.find(item => item.id === app);
  const keyboardOptions = { media, locale: locale.id, preferences: state.settings, setPreference: settings,
    blocked: Boolean(popup || contextMenu || power !== 'awake') };
  const appContent = () => {
    if (app === 'browser') return <WorkspaceBrowser opening={webEntry} hidden={Boolean(popup || contextMenu || assistantOpen || power !== 'awake' || media.air)}
      locked={focusLocked} open={openStudio} t={t}/>;
    if (studioApps.has(app)) return <Studio app={app} mode={mode} applyMode={applyMode} locked={focusLocked} toggleLock={toggleFocusLock}
      state={state} update={update} media={media} lastDirection={lastDirection} open={openStudio} overlayActive={overlayActive} t={t}/>;
    if (campusApps.has(app)) return <Campus key={app} app={app} state={state} update={update} t={t} formatDate={formatDate}
      assignmentTarget={assignmentTarget} onAssignmentStatus={recordAssignmentStatus} openApp={openApp}/>;
    if (app === 'study') return <Study state={state} update={update} onWriteTask={openWriteTask} onFocus={startFocus}/>;
    if (app === 'typing') return <TypingPractice {...keyboardOptions} onWrite={() => openApp('write')}/>;
    const checkInSlot = privateCheckIn.show ? <PrivateCheckIn mode={app === 'focus' ? 'focus' : 'write'} t={t}
      open={privateCheckIn.open} canArm={privateCheckIn.canArm} armed={privateCheckIn.armed} offer={privateCheckIn.offer}
      onOpen={privateCheckIn.openCard} onClose={privateCheckIn.closeCard} onStart={privateCheckIn.startReminders}
      onStop={privateCheckIn.stopReminders} onBreak={takeBreak}/> : null;
    if (app === 'write') return <Write draft={currentDraft} drafts={state.drafts} onSelectDraft={openDraft} checkIn={checkInSlot}
      edit={edit} onNew={makeDraft} onRead={readDraft} onBreak={takeBreak}
      onTitle={title => update(previous => ({ ...previous, drafts: previous.drafts.map(draft => draft.id === previous.activeDraftId ? { ...draft, title } : draft) }))}
      dictation={dictation} Keyboard={GestureKeyboard} gestureMode={media.inputEnabled} saveFailed={saveFailed}
      onSaveBookmark={activeSubject ? () => saveDraftToJournal(draftOf(stateRef.current)) : undefined}
      openSource={openReading} passageStatus={passageStatus}
      keyboardOptions={{ ...keyboardOptions, memory: state.drafts.map(item => item.body) }} onPractice={() => openApp('typing')}/>;
    if (app === 'focus') return <Focus timer={state.focus} date={now} act={act} tasks={state.tasks} onWrite={openWriteTask} checkIn={checkInSlot}/>;
    if (app === 'stillvoice') return <StillVoice sound={sound} onResume={resume} reduced={appearance.reducedMotion} volume={state.settings.volume} setVolume={value => settings('volume', value)}/>;
    if (app === 'affect') return <AffectChecker affect={affect} media={media} microphoneId={state.settings.microphoneId}
      microphoneLease={microphoneLease} onMicrophoneChange={value => settings('microphoneId', value)}
      language={locale.locale} otherAudioInput={dictation.active || recorderActive || terminalMic || voice.busy}
      beforeResultRead={() => {
        if (microphoneLease.isBusy() && !microphoneLease.isOwnedBy('affect')) return false;
        sound.stop();
        document.querySelectorAll('audio').forEach(player => player.pause());
        return true;
      }}
      openApp={openApp} quiet={appearance.quiet} onQuiet={value => settings('quiet', value)} t={t}/>;
    if (app === 'camera') return <Camera media={media} onPractice={() => openApp('typing')}
      onDwellChange={timings => settings('motionDwell', timings)}/>;
    if (app === 'connect') return <Connect pairing={pairing} study={study}/>;
    if (app === 'settings') return <div className="app-page settings-page">
      <div className="view-heading"><h1>{t('Settings')}</h1><div className="workspace-credit"><small className="workspace-version">StillVoice v{version}</small><small className="workspace-version">{t('Founded by Hansraj Tiwari')}</small></div></div>
      <section><h2>{t('Appearance')}</h2>
        <LanguagePicker value={preferences.language} change={value => settings('language', value)} t={t}/>
        <label className="setting-row">{t('Quiet View')}<input type="checkbox" data-gesture checked={appearance.quiet} onChange={e => settings('quiet', e.target.checked)}/></label>
        <label className="setting-row">{t('Larger text')}<input type="checkbox" data-gesture checked={appearance.largeText} onChange={e => settings('largeText', e.target.checked)}/></label>
        <label className="setting-row">{t('Reduce motion')}<input type="checkbox" data-gesture checked={appearance.reducedMotion} onChange={e => settings('reducedMotion', e.target.checked)}/></label>
        <label className="setting-row">{t('Do not disturb')}<input type="checkbox" data-gesture checked={preferences.dnd} onChange={e => settings('dnd', e.target.checked)}/></label>
      </section>
      <CompanionSettings language={preferences.language}/>
      <div id="personalization-settings"><Personalization preferences={desktopOptions} custom={wallpaper} settings={settings} t={t}/></div>
      <TaskbarPreferences preferences={preferences} desktopOptions={desktopOptions} settings={settings} t={t}/>
      <section><h2>{t('Devices')}</h2><MicrophonePicker id={state.settings.microphoneId} onChange={value => settings('microphoneId', value)} active={microphoneLease.isBusy()}/>
        <button className="button" data-gesture onClick={() => openApp('camera')}><CameraIcon size={17}/> {t('Camera and gesture settings')}</button></section>
      <section><h2>{t('Workspace')}</h2><button className="button" data-gesture onClick={exhibition}><Maximize size={18}/> {t(fullscreen ? 'Exit full screen' : 'Enter full screen')}</button>
        <button className="button" data-gesture onClick={toggleFocusLock}><LockKeyhole size={18}/> {t(focusLocked ? 'Exit Focus Lock' : 'Enter Focus Lock')}</button>
        <button className="button" data-gesture onClick={() => openApp('about')}><Monitor size={18}/> {t('About PC')}</button>
        <button className="button" data-gesture onClick={() => openApp('connect')}><MonitorSmartphone size={19}/> {t('Pair a device')}</button></section>
      <Suspense fallback={<p className="soft" role="status">Opening backup and recovery…</p>}>
        <WorkspaceBackup state={state} switchProfile={switchProfile}/>
      </Suspense>
    </div>;
    if (tools.has(app)) return <Tools
      app={app} state={state} update={update} openApp={openApp} selectDraft={selectDraft} explorerFolder={explorerFolder}
      journal={journal} onResumeEntry={resumeJournalEntry} onOpenSubjectTool={openSubjectTool}
      saveToJournal={activeSubject ? saveToJournal : undefined}
      openSource={openReading} savePassage={saveReadingPassage} passageStatus={passageStatus}
      speechActive={dictation.active || voice.busy} microphoneId={state.settings.microphoneId}
      microphoneLease={microphoneLease} onRecorderActivity={setRecorderActive}
      onReturn={returnFromTerminal} onMicrophone={setTerminalMic} stopAudio={sound.stop}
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
      case 'cirrus': setPopup(null); setAssistantOpen(value => !value); break;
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
      drafts: [...state.drafts].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, 200)
        .map(draft => ({ id: draft.id, title: draft.title })),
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
  const lowRef = useRef(null);
  useEffect(() => {
    function begin() {
      if (!lowRef.current) {
        const entered = enterLowStim({
          quiet: appearance.quiet, reducedMotion: appearance.reducedMotion, largeText: appearance.largeText,
          dnd: preferences.dnd, wallpaper: desktopOptions.wallpaper, volume: stateRef.current.settings.volume,
          focusLock: focusLocked, currentApp: appRef.current,
        });
        lowRef.current = entered;
        setLowStim(entered);
        settings('quiet', true);
        settings('reducedMotion', true);
        settings('largeText', true);
        settings('dnd', true);
        settings('wallpaper', 'paper');
        sound.stop();
      }
      setCalmView(view => view || 'too-much');
    }
    function openCalm(event) {
      if (event.detail === 'safety' || event.detail === 'power') {
        setCalmView(event.detail);
        return;
      }
      begin();
      if (event.detail) setCalmView(event.detail);
    }
    function leave() {
      const entered = lowRef.current;
      if (entered) {
        const previous = exitLowStim(entered);
        settings('quiet', previous.quiet === true);
        settings('reducedMotion', previous.reducedMotion === true);
        settings('largeText', previous.largeText === true);
        settings('dnd', previous.dnd === true);
        settings('wallpaper', previous.wallpaper || 'lake');
        if (Number.isFinite(previous.volume)) settings('volume', previous.volume);
        lowRef.current = null;
        setLowStim(null);
      }
      setCalmView(null);
    }
    function openPc() { setPcOpen(true); }
    function fromBridge(event) {
      if (event.detail === true) begin();
      else leave();
    }
    addEventListener('stillvoice:bridge-low-stim', fromBridge);
    addEventListener('stillvoice:too-much', begin);
    addEventListener('stillvoice:pc-open', openPc);
    addEventListener('stillvoice:calm-open', openCalm);
    addEventListener('stillvoice:calm-leave', leave);
    return () => {
      removeEventListener('stillvoice:bridge-low-stim', fromBridge);
      removeEventListener('stillvoice:too-much', begin);
      removeEventListener('stillvoice:pc-open', openPc);
      removeEventListener('stillvoice:calm-open', openCalm);
      removeEventListener('stillvoice:calm-leave', leave);
    };
  }, [appearance.quiet, appearance.reducedMotion, appearance.largeText, preferences.dnd, desktopOptions.wallpaper, focusLocked, sound]);
  useEffect(() => {
    if (!lowStim || !study.preview) return;
    bridgeQueue.current = holdBridge(bridgeQueue.current, study.preview, true).queue;
  }, [lowStim, study.preview]);
  const background = lowStim ? 'paper' : (desktopOptions.wallpaper === 'custom' && !wallpaper.url ? 'lake' : desktopOptions.wallpaper);
  return <>
  <div ref={desktopRoot} data-session-mood={mode} data-wallpaper={background} data-low-stim={lowStim ? 'true' : 'false'} data-wallpaper-fit={desktopOptions.wallpaperPosition}
    data-accent={desktopOptions.accent} inert={power !== 'awake'}
    style={{ '--desktop-dim': (100 - preferences.brightness) / 100,
      '--wallpaper-image': wallpaper.url ? `url("${wallpaper.url}")` : undefined }}
    className={'desktop paper-workspace' + (overlayActive ? ' showcase-workspace' : '') + (desktopOptions.compactBar ? ' compact-bar' : '') + (!desktopOptions.pinLabels ? ' icon-pins' : '')
      + (appearance.quiet ? ' quiet' : '') + (appearance.largeText ? ' large-text' : '') + (appearance.reducedMotion ? ' reduce-motion' : '')}>
    {overlayActive && <button className="button overlay-keyboard-quick" onClick={() => setPopup('quick')}>{t('Quick settings')}</button>}
    {focusLocked && <div className="focus-ribbon"><span><LockKeyhole size={16}/> {t('Focus Lock')} <kbd>Ctrl + \</kbd></span>
      <button className="button" data-gesture onClick={toggleFocusLock}>{t('Exit Focus Lock')}</button></div>}
    <main className={'desk-area' + (assistantOpen ? ' has-assistant' : '')} aria-label={t('Desktop')}
      tabIndex={0} onContextMenu={event => showContext(event, 'desktop')} onKeyDown={event => contextKey(event, 'desktop')}>
      {!open && <WorkspaceHome draft={currentDraft} tasks={state.tasks} today={today} focus={state.focus} now={now} mode={mode}
        openApp={openApp} openDraft={openDraft} startFocus={startFocus} t={t}/>}
      {open && <section ref={appPanel} className={'app-window window-' + app + (maximized ? ' maximized' : '')} aria-label={t(open.name) + ' ' + t('window')}
        onPlayCapture={event => { if (event.target.tagName === 'AUDIO') sound.stop(); }}>
        <header className="caption"><PaperMark size={29}/><span className="caption-brand">StillVoice</span>
          <span className="caption-app"><AppIcon id={app} size={22}/><span>{t(open.name)}</span></span>
          <div className="window-controls">
            {media.inputEnabled && <>
              <button title="Scroll page up" aria-label="Scroll page up" onClick={event => scrollPanel(event.currentTarget.closest('.caption')?.nextElementSibling, -1)} data-gesture><ChevronUp size={18}/></button>
              <button title="Scroll page down" aria-label="Scroll page down" onClick={event => scrollPanel(event.currentTarget.closest('.caption')?.nextElementSibling, 1)} data-gesture><ChevronDown size={18}/></button>
            </>}
            <button title="Minimize" aria-label="Minimize" onClick={() => openApp(null)} data-gesture><Minus size={16}/></button>
            <button title={maximized ? 'Restore window' : 'Maximize window'} aria-label={maximized ? 'Restore window' : 'Maximize window'} onClick={() => setMaximized(!maximized)} data-gesture><Square size={14}/></button>
            <button title="Close window" aria-label="Close window" onClick={() => closeRunning()} data-gesture><X size={18}/></button></div>
        </header>
        <Suspense fallback={<div className="app-page soft" role="status">Opening {open.name}…</div>}>{appContent()}</Suspense>
      </section>}
      {assistantOpen && <Quill draft={currentDraft} state={state} close={() => setAssistantOpen(false)} onRequest={ask} request={assistantMessage} proposal={proposal} apply={applyProposal} t={t}/>}
      {app !== 'connect' && study.available && !lowStim && (study.preview || study.message || bridgeQueue.current.length > 0) && <aside className="sv-study-floating" aria-label="Study Bridge update">
        <StudyBridgeControls bridge={study} local compact/>
        {study.message && <button className="sv-connect-secondary sv-study-dismiss" type="button" data-gesture
          onClick={study.dismissMessage}>Dismiss Study Bridge message</button>}
      </aside>}
    </main>
    <CalmKit open={Boolean(calmView)} view={calmView} lowStim={Boolean(lowStim)} reduced={appearance.reducedMotion || Boolean(lowStim)}
      focusLocked={focusLocked} volume={state.settings.volume} onClose={() => setCalmView(null)}
      onLeave={() => dispatchEvent(new Event('stillvoice:calm-leave'))} onOpen={setCalmView}/>
    <button type="button" className="too-much-switch" data-gesture data-too-much onClick={() => dispatchEvent(new Event('stillvoice:too-much'))}>Too much</button>
    <button type="button" className="pc-help-switch" data-gesture onClick={() => setPcOpen(true)}>Help with my PC</button>
    {pcOpen && <PcPanel onClose={() => setPcOpen(false)}/>}
    <StuckHelp app={app} focus={state.focus} tasks={state.tasks} focusLocked={focusLocked} paused={Boolean(lowStim)}
      affectOpen={app === 'affect'} checkInOpen={privateCheckIn.open} roomQuiet={Boolean(appearance.quiet || preferences.dnd)}
      onAction={handleStuck}/>
    <CompanionDock language={preferences.language} app={app} focus={state.focus} tasks={state.tasks}
      focusLocked={focusLocked} affectOpen={app === 'affect'} checkInOpen={privateCheckIn.open}
      roomQuiet={Boolean(appearance.quiet || preferences.dnd || lowStim)} dnd={preferences.dnd === true} onOpenSettings={() => openApp('settings')}/>
    {popup && <button className="close-layer" aria-label="Close menu" onClick={() => setPopup(null)}/>}
    {popup === 'start' && <StartMenu openApp={openApp} state={state} onDraft={openDraft} runPower={runPower} t={t}/>}
    {popup === 'notices' && <Notifications notices={notices} quiet={preferences.dnd} openApp={openApp} t={t} formatDate={formatDate}
      dismiss={dismissNotice}/>}
    {popup === 'quick' && <section className="flyout quick-panel" aria-label={t('Quick settings')}>
      <h2>{t('Quick settings')}</h2>
      {overlayActive && <SwitchToWindows disconnect={() => globalThis.stillvoiceDesktop.overlayAction('disconnect')} t={t}/>}
      <DisplayControls preferences={preferences} volume={state.settings.volume} settings={settings} t={t}/>
      {voice.available && <div className="voice-command-controls">
        <div className="actions">
          {voice.listening
            ? <button className="button primary" data-gesture onClick={voice.submit}><Square size={17}/> Send voice command</button>
            : <button className="button" data-gesture disabled={voice.busy} onClick={voice.start}><AudioLines size={18}/> Voice command</button>}
          {voice.busy && <button className="button" data-gesture onClick={voice.cancel}>Cancel voice command</button>}
        </div>
        {voice.canUseVocal && <div className="actions">
          <button className="button" data-gesture onClick={voice.calibrateVocal} disabled={voice.busy}>
            {voice.vocalReady ? 'Recalibrate vocal activation' : 'Calibrate vocal activation'}
          </button>
          {voice.vocalReady && <button className="button" data-gesture onClick={voice.armVocal} disabled={voice.busy}>
            Turn on vocal activation
          </button>}
          {voice.canUseWake && <button className="button" data-gesture onClick={voice.armWake} disabled={voice.busy}>
            Listen for Hey StillVoice
          </button>}
        </div>}
        <p className="soft" role="status">{voice.message || 'English · Try “Open Write” or “Start a 25-minute focus timer.”'}</p>
      </div>}
      <button className="button" type="button" data-gesture onClick={() => applyViewVoiceAction({ kind: 'show-numbers' })}>Show numbers</button>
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
    {(!overlayActive || media.air) && <nav ref={tray} className={'taskbar ' + (preferences.barLayout === 'centered' ? 'bar-centered ' : '') + (preferences.barMotion ? 'bar-motion' : '')}
      aria-label={t('Taskbar')} tabIndex={0} onContextMenu={event => showContext(event, 'taskbar')} onKeyDown={event => contextKey(event, 'taskbar')}>
      <div className="taskbar-start"><button className="paper-start-button" type="button" data-voice-nav="tray:start" data-workspace-control="" aria-expanded={popup === 'start'} data-gesture onClick={() => setPopup(popup === 'start' ? null : 'start')}><PaperMark size={29}/><span>{t('Start')}</span></button>
        {[...preferences.pins.filter(id => !closedApps.includes(id)), ...runningApps.filter(id => !preferences.pins.includes(id))].map(id => {
          const item = apps.find(entry => entry.id === id);
          if (!item) return null;
          const label = t(item.name);
          const current = app === id;
          const running = runningApps.includes(id);
          return <span className={'taskbar-app' + (running ? ' is-running' : '')} key={id}>
            <button type="button" data-voice-nav={'pin:' + id} title={label} className={'pin' + (current ? ' is-current' : '')} data-gesture aria-current={current ? 'page' : undefined} onClick={() => openApp(id)}><AppIcon id={id}/><span>{label}</span></button>
            {running && <button type="button" className="pin-close" aria-label={t('Close') + ' ' + label} title={t('Close') + ' ' + label} onClick={() => closeRunning(id)}><X size={13}/></button>}
          </span>;
        })}</div>
      {(state.focus.status === 'running' || state.focus.status === 'paused') && <button className="tray-timer" data-gesture onClick={() => openApp('focus')} aria-label="Open running focus session"><Timer size={18}/>{timeLabel(remainingMs(state.focus, now), state.focus.mode === 'stopwatch')}</button>}
      <div className="taskbar-end"><button data-gesture aria-expanded={assistantOpen} onClick={() => { setPopup(null); setAssistantOpen(!assistantOpen); }}><Feather size={22}/><span>Quill</span></button>
        <button className="quick-button" data-gesture data-workspace-control="" aria-expanded={popup === 'quick'} onClick={() => setPopup(popup === 'quick' ? null : 'quick')}><Settings2 size={22}/><span>{t('Quick settings')}</span></button>
        <DateTray expanded={popup === 'notices'} toggle={() => setPopup(popup === 'notices' ? null : 'notices')}
          notices={notices} quiet={preferences.dnd} t={t} formatDate={formatDate} clockVisible={desktopOptions.clockVisible}/>
        {(media.status === 'live' || micOn) && <button className="live-device" data-gesture onClick={() => setPopup('quick')}>{[media.status === 'live' && 'Camera on', micOn && 'Mic on'].filter(Boolean).join(' · ')}</button>}
        {affect.tray && <button className="live-device" data-gesture aria-label={t('Open Affect Check')} onClick={() => openApp('affect')}>{t(affect.tray)}</button>}
      </div>
    </nav>}
    {contextMenu && <ContextMenu menu={contextMenu} items={contextItems} close={() => setContextMenu(null)} t={t}/>}
    <DirectionPad media={media} command={runDirection} practice={app === 'guide'} t={t}/>
    {!contextMenu && popup !== 'quick' && <NumberedNavigation targets={numbers.targets} voice={voice}
      close={() => { numbers.clear(); voice.cancel(); }}/>}
    {preferences.brightness < 100 && <div className="brightness-layer" aria-hidden="true"/>}
  </div>
  {power !== 'awake' && <PowerScreen power={power} wake={wakePower} t={t} formatDate={formatDate}/>}
  {power === 'awake' && media.visual.view && <VisualCalibration view={media.visual.view} cancel={cancelVisualCalibration}/>}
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
