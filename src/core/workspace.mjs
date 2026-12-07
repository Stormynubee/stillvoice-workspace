export const apps = [
  { id: 'study', name: 'Study', description: 'Assignments and weekly agenda', group: 'study' },
  { id: 'write', name: 'Write', description: 'Notes, drafts and dictation', group: 'study' },
  { id: 'files', name: 'Files', description: 'Import, export and browse your work' },
  { id: 'reader', name: 'Reader', description: 'Read text and PDF files aloud', group: 'study' },
  { id: 'focus', name: 'Focus', description: 'Pomodoro, countdown and stopwatch' },
  { id: 'calculator', name: 'Calculator', description: 'Arithmetic, equations and history' },
  { id: 'camera', name: 'Camera', description: 'Webcam, face mesh and hand input' },
  { id: 'affect', name: 'Affect Check', description: 'Local reflection from expression, pulse, voice tone, and typing rhythm' },
  { id: 'recorder', name: 'Recorder', description: 'Local audio and voice notes' },
  { id: 'stillvoice', name: 'StillVoice', description: 'Silence, meditation and calming audio' },
  { id: 'connect', name: 'Connect', description: 'Pair a phone or a second PC' },
  { id: 'settings', name: 'Settings', description: 'Devices, appearance, accessibility and exhibition' },
  { id: 'flashcards', name: 'Flashcards', description: 'Create decks and review answers', group: 'study' },
  { id: 'whiteboard', name: 'Whiteboard', description: 'Visual notes and diagrams', group: 'study' },
  { id: 'lab', name: 'Lab Notebook', description: 'Record trials and export measurements', group: 'study' },
  { id: 'clock', name: 'Clock', description: 'Clock, stopwatch and alarms' },
  { id: 'roster', name: 'Class Roster', description: 'Manage student names and roll numbers', group: 'school' },
  { id: 'attendance', name: 'Attendance', description: 'Record and export daily attendance', group: 'school' },
  { id: 'assignments', name: 'Assignments', description: 'Publish, submit and review assignments', group: 'school' },
  { id: 'timetable', name: 'Timetable', description: 'Schedule lessons and examinations', group: 'school' },
  { id: 'grades', name: 'Gradebook', description: 'Record and export marks and feedback', group: 'school' },
  { id: 'notices', name: 'Noticeboard', description: 'Create school announcements and reminders', group: 'school' },
  { id: 'resources', name: 'Resources', description: 'Organize course links and workspace files', group: 'school' },
  { id: 'modes', name: 'Modes', description: 'Change your workspace for the current session', group: 'study' },
  { id: 'reset', name: 'Reset Room', description: 'Take a grounding pause and choose one next step', group: 'study' },
  { id: 'guide', name: 'Guide', description: 'Practice hand and face gestures and learn shortcuts' },
  { id: 'typing', name: 'Typing Practice', description: 'Compare typing speed and accuracy in accessible keyboards', group: 'study' },
  { id: 'about', name: 'About PC', description: 'View Windows, hardware and workspace information' },
  { id: 'browser', name: 'Browser', description: 'Search the web and open HTTPS pages' },
  { id: 'terminal', name: 'Terminal', description: 'Run a local shell and work through course commands', group: 'study' },
  { id: 'journal', name: 'Journal', description: 'Organize subjects and resume saved drafts and readings', group: 'study' },
];

export function searchApps(query) {
  const text = query.trim().toLowerCase();
  return apps.filter(app => (app.name + ' ' + app.description).toLowerCase().includes(text));
}

export function nowDate(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const times = { focus: 25, break: 5, 'long-break': 15 };
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const knownPhases = Object.keys(times);
const clampDuration = (value, fallback) => Number.isFinite(Number(value))
  ? Math.min(180, Math.max(1, Number(value))) : fallback;

export function defaultFocus() {
  return {
    phase: 'focus', status: 'idle', completed: 0, settings: { ...times },
    durationMs: 25 * 60_000, deadline: null, pausedRemaining: null,
    mode: 'pomodoro', started: null, elapsed: 0, taskId: null,
  };
}

export function remainingMs(focus, now = Date.now()) {
  if (focus.mode === 'stopwatch') {
    return focus.elapsed + (focus.status === 'running' ? Math.max(0, now - focus.started) : 0);
  }
  if (focus.status === 'running') return Math.max(0, focus.deadline - now);
  if (focus.status === 'paused') return focus.pausedRemaining;
  if (focus.status === 'finished') return 0;
  return focus.durationMs;
}

export function focusAction(focus, action, now = Date.now(), payload = {}) {
  if (action === 'tick') {
    if (focus.mode === 'stopwatch' || focus.status !== 'running' || remainingMs(focus, now) > 0) return focus;
    return {
      ...focus, status: 'finished', deadline: null,
      completed: focus.completed + Number(focus.mode === 'pomodoro' && focus.phase === 'focus'),
    };
  }
  if (action === 'start') {
    if (!['idle', 'paused'].includes(focus.status)) return focus;
    return {
      ...focus, status: 'running', started: now,
      deadline: focus.mode === 'stopwatch' ? null : now + remainingMs(focus, now), pausedRemaining: null,
    };
  }
  if (action === 'pause' && focus.status === 'running') {
    if (focus.mode === 'stopwatch') return { ...focus, status: 'paused', elapsed: remainingMs(focus, now) };
    const finished = focusAction(focus, 'tick', now);
    return finished !== focus ? finished
      : { ...focus, status: 'paused', pausedRemaining: remainingMs(focus, now), deadline: null };
  }
  if (action === 'end') {
    return { ...focus, status: 'idle', pausedRemaining: null, deadline: null, started: null, elapsed: 0 };
  }
  if (action === 'set-mode') {
    const mode = payload.mode;
    if (!['pomodoro', 'countdown', 'stopwatch'].includes(mode) || focus.status === 'running') return focus;
    return {
      ...focus, mode, phase: 'focus', status: 'idle', started: null, deadline: null,
      pausedRemaining: null, elapsed: 0,
      durationMs: (mode === 'countdown' ? clampDuration(payload.minutes ?? 10, 10) : focus.settings.focus) * 60_000,
    };
  }
  if (action === 'configure') {
    const settings = Object.fromEntries(knownPhases.map(phase => [
      phase, clampDuration(payload[phase] ?? focus.settings[phase], times[phase]),
    ]));
    const durationMs = focus.status === 'idle' && focus.mode !== 'stopwatch'
      ? (focus.mode === 'countdown' ? clampDuration(payload.minutes ?? focus.durationMs / 60_000, 10) : settings[focus.phase]) * 60_000
      : focus.durationMs;
    return { ...focus, settings, durationMs };
  }
  if (action === 'task') return { ...focus, taskId: payload.taskId || null };
  if (action === 'next' || action === 'skip') {
    if (action === 'next' && focus.status !== 'finished') return focus;
    if (focus.mode !== 'pomodoro') return focusAction(focus, 'end', now);
    const longBreak = focus.completed > 0 && focus.completed % 4 === 0 && focus.status === 'finished';
    const phase = focus.phase === 'focus' ? (longBreak ? 'long-break' : 'break') : 'focus';
    return {
      ...focus, phase, status: 'idle', deadline: null, pausedRemaining: null, started: null,
      durationMs: focus.settings[phase] * 60_000,
    };
  }
  return focus;
}

export function createInitialState() {
  const date = nowDate();
  return {
    schema: 1,
    activeDraftId: 'history',
    resumeApp: null,
    drafts: [{
      id: 'history', title: 'History draft', body: 'The rain stopped.\nI finished my first draft.',
      selectionStart: 0, selectionEnd: 0, revision: 0, updatedAt: Date.now(), history: [],
    }],
    tasks: [
      { id: 'history-task', title: 'Finish history draft', course: 'History', date, completed: false, draftId: 'history', checklist: [] },
      { id: 'algebra-task', title: 'Review algebra notes', course: 'Mathematics', date, completed: false, draftId: null, checklist: [] },
    ],
    settings: { quiet: false, reducedMotion: false, largeText: false, volume: 0.35, chime: false, wallpaper: 'paper', cameraId: '', microphoneId: '' },
    focus: defaultFocus(),
    tools: {},
  };
}

export function normalizeState(value) {
  const initial = createInitialState();
  if (!value || value.schema !== 1) return initial;
  const drafts = Array.isArray(value.drafts) ? value.drafts.filter(draft =>
    typeof draft?.id === 'string' && typeof draft.body === 'string' && typeof draft.title === 'string'
  ).map(draft => ({ ...draft, ...range(draft.body, draft.selectionStart, draft.selectionEnd),
    revision: Number.isSafeInteger(draft.revision) ? draft.revision : 0,
    history: Array.isArray(draft.history) ? draft.history.slice(-12) : [],
  })) : initial.drafts;
  return {
    ...initial, ...value, drafts,
    settings: { ...initial.settings, ...value.settings },
    focus: { ...initial.focus, ...value.focus, settings: { ...initial.focus.settings, ...value.focus?.settings } },
    tasks: Array.isArray(value.tasks) ? value.tasks : initial.tasks,
    activeDraftId: drafts.find(draft => draft.id === value.activeDraftId)?.id ?? drafts[0]?.id ?? null,
  };
}

function clampOffset(text, offset) {
  const n = Number(offset);
  return Number.isFinite(n) ? Math.min(text.length, Math.max(0, Math.trunc(n))) : 0;
}

function range(body, start, end = start) {
  const a = clampOffset(body, start);
  const b = clampOffset(body, end);
  return { selectionStart: Math.min(a, b), selectionEnd: Math.max(a, b) };
}

function previousGrapheme(body, end) {
  if (end === 0) return 0;
  return graphemes.segment(body).containing(end - 1)?.index ?? end - 1;
}

export function draftOf(state) {
  return state.drafts.find(draft => draft.id === state.activeDraftId) ?? null;
}

export function makeStudyTask({ title, course = '', date = nowDate(), draftId = null } = {}) {
  return { id: globalThis.crypto.randomUUID(), title: title.trim(), course: course.trim(), date, completed: false, draftId, checklist: [] };
}

export function newDraft(state, title = 'Untitled draft') {
  const id = globalThis.crypto.randomUUID();
  return { ...state, activeDraftId: id, drafts: [...state.drafts, {
    id, title, body: '', selectionStart: 0, selectionEnd: 0, revision: 0, history: [], updatedAt: Date.now(),
  }] };
}

export function editDocument(state, action) {
  const draft = draftOf(state);
  if (!draft) return state;
  const { body, selectionStart, selectionEnd } = draft;
  let change;
  if (action.type === 'select') {
    change = range(body, action.start, action.end);
    if (selectionStart === change.selectionStart && selectionEnd === change.selectionEnd) return state;
  } else if (action.type === 'undo') {
    const entry = draft.history.at(-1);
    if (!entry) return state;
    change = { ...entry, history: draft.history.slice(0, -1), revision: draft.revision + 1 };
  } else {
    let nextText;
    let nextRange;
    if (action.type === 'replace') {
      nextText = String(action.body ?? '');
      nextRange = range(nextText, action.start, action.end);
    } else if (action.type === 'replace-range') {
      const { target, start, end, text } = action;
      if (!target || target.id !== draft.id || target.revision !== draft.revision ||
          target.selectionStart !== selectionStart || target.selectionEnd !== selectionEnd ||
          !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
          start < 0 || start > end || end > body.length || typeof text !== 'string') return state;
      nextText = body.slice(0, start) + text + body.slice(end);
      nextRange = range(nextText, start + text.length);
    } else {
      let start = selectionStart;
      const end = selectionEnd;
      const text = action.type === 'backspace' ? '' : action.type === 'space' ? ' ' : String(action.text ?? '');
      if (action.type === 'backspace' && start === end) start = previousGrapheme(body, start);
      nextText = body.slice(0, start) + text + body.slice(end);
      nextRange = range(nextText, start + text.length);
    }
    if (nextText.length > 200_000) return state;
    if (nextText === body) return editDocument(state, { type: 'select', start: nextRange.selectionStart, end: nextRange.selectionEnd });
    change = {
      body: nextText, ...nextRange, revision: draft.revision + 1,
      history: [...draft.history, { body, selectionStart, selectionEnd }].slice(-12),
    };
  }
  return {
    ...state,
    drafts: state.drafts.map(item => item.id === draft.id ? { ...item, ...change, updatedAt: Date.now() } : item),
  };
}

export function timeLabel(ms, elapsed = false) {
  const seconds = elapsed ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  return Math.floor(seconds / 60).toString().padStart(2, '0') + ':' + (seconds % 60).toString().padStart(2, '0');
}
