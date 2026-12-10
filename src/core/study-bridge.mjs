import { MAX_STUDY_INSTRUCTION, MAX_STUDY_NOTE, STUDY_LIFETIME, studyAction, studyRequest } from '../../server/study-wire.mjs';
import { editDocument, focusAction, makeStudyTask, newDraft, nowDate } from './workspace.mjs';
import { voiceCommand } from './voice-commands.mjs';

const tidy = text => text.trim().replace(/\s+/g, ' ');
const error = (code, message) => ({ ok: false, error: code, message });
const success = (message, extra) => ({ ok: true, message, ...extra });

function focusMinutes(text) {
  const command = voiceCommand(`start a ${text} minute focus timer`);
  return command?.kind === 'start-focus' && command.minutes <= 120 ? command.minutes : null;
}

export function parseStudyInput(raw, note) {
  if (typeof raw !== 'string' || raw.length > MAX_STUDY_INSTRUCTION) return null;
  const text = tidy(raw).replace(/[.!?]+$/, '');
  const normal = text.toLowerCase().replace(/[\p{Dash_Punctuation}]+/gu, ' ');
  const view = /^(?:open|show) (write|study|focus)$/.exec(normal)?.[1];
  if (view && !note) return { action: { kind: 'open', view } };
  const timer = /^(pause|resume) (?:the )?focus timer$/.exec(normal)?.[1];
  const focus = voiceCommand(timer ? `${timer} focus` : text);
  if (!note && ['pause-focus', 'resume-focus', 'start-focus'].includes(focus?.kind)) {
    const action = studyAction({ kind: 'focus', operation: focus.kind.split('-')[0], ...(focus.minutes ? { minutes: focus.minutes } : {}) });
    return action ? { action } : null;
  }
  const standalone = /^start (?:a )?(.+) minutes? focus session$/i.exec(normal);
  if (standalone && !note) {
    const minutes = focusMinutes(standalone[1]);
    return minutes ? { action: { kind: 'focus', operation: 'start', minutes } } : null;
  }
  // The text after the colon is data. Only the exact, documented sentence at
  // the end is a shortcut for adding a task/timer; a separate note is literal.
  const colon = raw.indexOf(':');
  const heading = colon < 0 ? text : raw.slice(0, colon).trim();
  const task = !note && colon >= 0 && /^(?:create|add)\s+(?:an?\s+)?(?:(.{1,80}?)\s+)?task$/i.exec(heading);
  if (task) {
    const action = studyAction({ kind: 'task', title: raw.slice(colon + 1).trim(), ...(task[1] ? { course: task[1] } : {}) });
    return action ? { action } : null;
  }
  const capture = /^(?:save this as|save|capture)\s+(?:an?\s+)?(?:(.{1,80}?)\s+)?note(\s+as\s+a\s+task)?$/i.exec(heading);
  const structured = note && /^save (?:as )?(?:an? )?(?:(.{1,80}?) )?note(?: and (?:make )?(?:a )?task)?(?: and start (?:a )?(.+?)[\s\p{Dash_Punctuation}]+minutes? focus (?:session|timer))?$/iu.exec(text);
  let action;
  if (structured) {
    const minutes = structured[2] ? focusMinutes(structured[2].toLowerCase().replace(/[\p{Dash_Punctuation}]+/gu, ' ')) : undefined;
    if (structured[2] && !minutes) return null;
    action = studyAction({ kind: 'capture', ...(structured[1] ? { course: structured[1] } : {}),
      task: / and (?:make )?(?:a )?task(?: and |$)/i.test(text), ...(minutes ? { minutes } : {}) });
  } else if (capture) {
    let body = note || (colon >= 0 ? raw.slice(colon + 1).trim() : '');
    const suffix = !note && /[.!?]\s+Make it a task(?: and start a (.+?)[\s\p{Dash_Punctuation}]+minutes? focus (?:session|timer))?[.!?]*$/iu.exec(body);
    const minutes = suffix?.[1] ? focusMinutes(suffix[1].toLowerCase().replace(/[\p{Dash_Punctuation}]+/gu, ' ')) : undefined;
    if (suffix?.[1] && !minutes) return null;
    if (suffix) body = body.slice(0, suffix.index + 1);
    note = body;
    action = studyAction({ kind: 'capture', ...(capture[1] ? { course: capture[1] } : {}),
      task: Boolean(suffix || capture[2]), ...(minutes ? { minutes } : {}) });
  }
  return action ? { action, note: note?.trim() } : null;
}

export const parseStudyCommand = text => parseStudyInput(text)?.action ?? null;

function completeAction(action, note) {
  if (action.kind !== 'capture') return action;
  const title = action.title || tidy(note).replace(/[.!?]+$/, '').slice(0, 100).trim() || 'Study note';
  return { ...action, title };
}

function captureNote(state, action, note, at) {
  const created = newDraft(state, action.title);
  const edited = editDocument(created, { type: 'insert', text: note });
  const draft = edited.drafts.at(-1);
  if (draft.body !== note) throw Error('Could not save this note.');
  const task = action.task ? makeStudyTask({ title: action.title, course: action.course, draftId: draft.id, date: nowDate(new Date(at)) }) : null;
  return {
    state: task ? { ...edited, tasks: [...edited.tasks, task] } : edited,
    undo: { originalActive: state.activeDraftId, draft, task },
  };
}

function undoCapture(state, receipt) {
  const task = receipt.task && state.tasks.find(item => item.id === receipt.task.id);
  if (receipt.task && (JSON.stringify(task) !== JSON.stringify(receipt.task) || state.focus.taskId === receipt.task.id)) return null;
  if (!receipt.draft) {
    return task ? { ...state, tasks: state.tasks.filter(item => item.id !== task.id) } : null;
  }
  const draft = state.drafts.find(item => item.id === receipt.draft.id);
  if (!draft || draft.revision !== receipt.draft.revision || draft.body !== receipt.draft.body || draft.title !== receipt.draft.title ||
    state.tasks.some(item => item.draftId === draft.id && item.id !== receipt.task?.id)) return null;
  const drafts = state.drafts.filter(item => item.id !== draft.id);
  return { ...state, drafts, tasks: state.tasks.filter(item => item.id !== receipt.task?.id),
    activeDraftId: state.activeDraftId === draft.id
      ? (drafts.find(item => item.id === receipt.originalActive) ?? drafts[0])?.id ?? null
      : state.activeDraftId };
}

function applyFocus(state, action, at) {
  const { focus } = state;
  const expected = { start: 'idle', pause: 'running', resume: 'paused' }[action.operation];
  if (focus.status !== expected) return null;
  let next = focus;
  if (action.operation === 'start' && action.minutes !== undefined) {
    next = focusAction(next, 'set-mode', at, { mode: 'countdown', minutes: action.minutes });
  }
  next = focusAction(next, action.operation === 'pause' ? 'pause' : 'start', at);
  return next === focus || next.status !== (action.operation === 'pause' ? 'paused' : 'running') ? null : { ...state, focus: next };
}

export function createStudyBridge({ state, save, open, onChange = () => {}, onLowStim = () => {}, propose, now = Date.now, id = () => crypto.randomUUID() }) {
  let pending = null;
  let receipt = null;
  let generation = 0;
  let interpreting = null;
  let available = true;
  const view = () => ({ preview: pending?.preview ?? null, undoId: receipt?.id ?? null });
  const emit = () => onChange(view());
  const matches = (entry, source, requested) => entry?.id === requested && (source === 'pc' || entry.source === source);
  function clear(source) {
    if (!source || interpreting === source || pending?.source === source) {
      generation++;
      interpreting = null;
    }
    let changed = false;
    if (pending && (!source || pending.source === source)) { pending = null; changed = true; }
    if (receipt && (!source || receipt.source === source)) { receipt = null; changed = true; }
    if (changed) emit();
  }
  function expire() {
    if (pending && pending.preview.expiresAt <= now()) {
      pending = null; generation++; interpreting = null; emit();
    }
  }
  function apply(entry) {
    const { action, note } = entry.preview;
    const current = state();
    const at = now();
    if (action.kind === 'open') {
      open(action.view);
      return success(`Opened ${action.view}.`);
    }
    if (action.kind === 'focus') {
      if (current.focus !== entry.focus) return error('changed', 'The focus session changed. Request a new preview.');
      const next = applyFocus(current, action, at);
      if (!next) return error('changed', 'This focus action no longer fits the current timer.');
      try { save(next); } catch { return error('save_failed', 'The focus change could not be saved.'); }
      open('focus');
      return success(`Focus ${action.operation === 'start' ? 'started' : action.operation === 'resume' ? 'resumed' : 'paused'}.`);
    }
    if (action.kind === 'task') {
      const task = makeStudyTask({ title: action.title, course: action.course, date: nowDate(new Date(at)) });
      try { save({ ...current, tasks: [...current.tasks, task] }); }
      catch { return error('save_failed', 'The task was not saved.'); }
      receipt = { id: id(), source: entry.source, undo: { task } };
      emit();
      open('study');
      return success('Study task saved.', { undoId: receipt.id });
    }
    let captured;
    try {
      captured = captureNote(current, action, note, at);
      save(captured.state);
    } catch {
      return error('save_failed', 'The note was not saved. No task or timer was changed.');
    }
    receipt = { id: id(), source: entry.source, undo: captured.undo };
    emit();
    let message = action.task ? 'Note and linked Study task saved.' : 'Note saved.';
    if (action.minutes) {
      const idle = current.focus === entry.focus && applyFocus(state(), { operation: 'start', minutes: action.minutes }, at);
      if (idle) {
        try { save(idle); open('focus'); message += ' Focus started.'; }
        catch { message += ' The focus timer could not be saved.'; }
      } else message += ' The focus timer was not changed.';
    }
    if (!action.minutes || state().focus === current.focus) open('write');
    return success(message, { undoId: receipt.id });
  }
  async function dispatch(source, input, context) {
    const request = studyRequest(input);
    expire();
    if (!available) return error('unavailable', 'Unlock StillVoice and try again.');
    if (!request) return error('invalid_command', 'That is not a valid Study Bridge request.');
    if (request.type === 'undo') {
      if (!matches(receipt, source, request.id)) return error('expired', 'There is no matching capture to undo.');
      if (typeof receipt.undo?.lowStim === 'boolean') {
        const on = receipt.undo.lowStim;
        onLowStim(on);
        receipt = null;
        emit();
        return success(on ? 'Low-stim is on.' : 'Low-stim is off.');
      }
      const restored = undoCapture(state(), receipt.undo);
      if (!restored) return error('changed', 'The saved note or task has changed. Nothing was undone.');
      try { save(restored); } catch { return error('save_failed', 'Undo could not be saved. Try again on the PC.'); }
      const wasTask = !receipt.undo.draft;
      receipt = null;
      emit();
      return success(wasTask ? 'Study task undone. The timer was not changed.' : 'Note and any linked task undone. The timer was not changed.');
    }
    if (request.type !== 'propose' && !matches(pending, source, request.id)) {
      return error('expired', 'This preview has changed or expired. Request a new preview.');
    }
    if (request.type === 'cancel') {
      generation++;
      interpreting = null;
      pending = null;
      emit();
      return success('Cancelled. Nothing was changed.');
    }
    if (request.type === 'confirm') {
      const entry = pending;
      pending = null;
      generation++;
      interpreting = null;
      emit();
      return apply(entry);
    }
    if (interpreting || (pending && request.type === 'propose')) {
      return error('pending', 'Confirm, edit, or cancel the current preview first.');
    }
    const attempt = ++generation;
    const started = now();
    const expectedFocus = state().focus;
    const discord = source.startsWith('discord:');
    const execution = discord ? context?.execution : undefined;
    const replacing = request.type === 'replace' ? pending : null;
    const voice = execution === 'voice' || Boolean(replacing?.preview.transcript);
    const explicitAsk = /^ask:/i.test(request.text ?? '');
    const forceReview = voice || execution === 'review' || (discord && explicitAsk) || Boolean(replacing?.forceReview);
    if (voice && explicitAsk) return error('unknown_request', 'Voice requests need an exact study command.');
    let parsed = request.action ? { action: request.action, note: request.note } : parseStudyInput(request.text, request.note);
    // Natural-language requests marked "Ask:" are explicit cloud opt-in for
    // this instruction. A separate note field stays out of the model call.
    const ask = !parsed && /^ask:\s+([^:\r\n]{1,280})$/i.exec(request.text ?? '')?.[1];
    if (ask) parsed = parseStudyInput(ask, request.note);
    const cloud = Boolean(ask && !parsed && propose);
    if (cloud) {
      interpreting = source;
      try {
        const action = studyAction(await propose(ask));
        parsed = { action: action?.kind === 'task' ? null : action, note: request.note };
      }
      catch { /* Offline path stays available. */ }
      if (attempt === generation) interpreting = null;
      if (attempt !== generation || !available || now() - started >= STUDY_LIFETIME) {
        return error('expired', 'The request expired. Nothing was changed.');
      }
    }
    if (!parsed?.action) return error('unknown_request', 'Try “Open Study”, “Start a 10-minute focus timer”, or “Save a Science note: …”.');
    let { action, note } = parsed;
    if (action.kind === 'low-stim') {
      onLowStim(action.on === true);
      receipt = { id: id(), source, undo: { lowStim: action.on !== true } };
      emit();
      return success(action.on ? 'Low-stim is on.' : 'Low-stim is off.', { undoId: receipt.id });
    }
    if (action.kind === 'open' && !cloud && !forceReview) {
      if (request.type === 'replace') return error('invalid_command', 'Cancel the preview before navigating.');
      open(action.view);
      return success(`Opened ${action.view}.`);
    }
    if (action.kind === 'capture') {
      if (!note || note.length > MAX_STUDY_NOTE) return error('note_needed', 'Enter a separate note of up to 1,500 characters before previewing.');
      action = completeAction(action, note);
    } else if (note) return error('invalid_command', 'This study action does not save a note.');
    if (execution === 'instant' && !forceReview && !cloud && !replacing && request.text && !request.action) {
      return apply({ source, focus: expectedFocus, preview: { action, note } });
    }
    const transcript = voice && (context?.transcript || request.text || replacing?.preview.transcript);
    const preview = { id: id(), action, ...(note ? { note } : {}), ...(transcript ? { transcript } : {}), expiresAt: now() + STUDY_LIFETIME };
    pending = { id: preview.id, source: replacing?.source ?? source, focus: expectedFocus, preview, forceReview };
    emit();
    return success('Review the Study Bridge preview.', { preview });
  }
  return {
    view, clear, expire, dispatch,
    source(id) { return id && pending?.id === id ? pending.source : id && receipt?.id === id ? receipt.source : null; },
    viewFor(source) {
      return { ok: true, ...(pending?.source === source ? { preview: pending.preview } : {}),
        ...(receipt?.source === source ? { undoId: receipt.id } : {}) };
    },
    setAvailable(value) { if (available !== value) { available = value; if (!value) clear(); } },
  };
}
