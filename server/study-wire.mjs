export const MAX_STUDY_INSTRUCTION = 2000;
export const MAX_STUDY_NOTE = 1500;
export const STUDY_LIFETIME = 120_000;

const limit = (value, max) => typeof value === 'string' && value.trim().length && value.length <= max;
export const studyId = value => typeof value === 'string' && /^[a-z0-9_-]{16,64}$/i.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => Object.keys(value).every(key => allowed.includes(key));
const duration = value => Number.isInteger(value) && value >= 1 && value <= 120;
const label = (value, max) => limit(value, max) && !/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(value);

export function studyRequest(value) {
  if (!object(value) || value.v !== 1) return null;
  const { type, id, text, note, action } = value;
  if (type === 'propose' || type === 'replace') {
    if (!keys(value, ['v', 'type', 'id', 'text', 'note', 'action']) ||
      (type === 'replace' ? !studyId(id) : id !== undefined) ||
      (note !== undefined && !limit(note, MAX_STUDY_NOTE))) return null;
    if (action !== undefined ? text !== undefined || !studyAction(action) : !limit(text, MAX_STUDY_INSTRUCTION)) return null;
    return {
      v: 1, type, ...(id ? { id } : {}),
      ...(action ? { action: studyAction(action) } : { text: text.trim() }), ...(note ? { note: note.trim() } : {}),
    };
  }
  if (['confirm', 'cancel', 'undo'].includes(type) && studyId(id) && keys(value, ['v', 'type', 'id'])) return { v: 1, type, id };
  return null;
}

export function studyAction(value) {
  if (!object(value)) return null;
  const { kind, view, operation, minutes, task, title, course } = value;
  if (kind === 'open' && ['write', 'study', 'focus'].includes(view) && keys(value, ['kind', 'view'])) return { kind, view };
  if (kind === 'low-stim' && (value.on === true || value.on === false) && keys(value, ['kind', 'on'])) return { kind, on: value.on };
  if (kind === 'task' && keys(value, ['kind', 'title', 'course']) && label(title, 100) &&
    (course === undefined || label(course, 80))) {
    return { kind, title: title.trim(), ...(course ? { course: course.trim() } : {}) };
  }
  if (kind === 'focus' && ['start', 'pause', 'resume'].includes(operation) && keys(value, ['kind', 'operation', 'minutes']) &&
    (minutes === undefined || operation === 'start' && duration(minutes))) {
    return { kind, operation, ...(minutes === undefined ? {} : { minutes }) };
  }
  if (kind === 'capture' && typeof task === 'boolean' && keys(value, ['kind', 'course', 'title', 'task', 'minutes']) &&
    (minutes === undefined || duration(minutes)) && (title === undefined || limit(title, 100)) &&
    (course === undefined || limit(course, 80))) {
    return { kind, task, ...(minutes === undefined ? {} : { minutes }), ...(title ? { title: title.trim() } : {}),
      ...(course ? { course: course.trim() } : {}) };
  }
  return null;
}

// Relay only the request's own proposal/result, never a workspace snapshot or draft.
export function publicStudyResult(result) {
  if (!object(result) || typeof result.ok !== 'boolean') return null;
  const { ok, error, message, undoId, preview } = result;
  const out = { ok };
  if (typeof error === 'string' && /^[a-z_]{1,48}$/.test(error)) out.error = error;
  if (limit(message, 256)) out.message = message;
  if (studyId(undoId)) out.undoId = undoId;
  if (object(preview) && studyId(preview.id) && Number.isSafeInteger(preview.expiresAt)) {
    const action = studyAction(preview.action);
    if (action) out.preview = {
      id: preview.id, expiresAt: preview.expiresAt, action,
      ...(action.kind === 'capture' && limit(preview.note, MAX_STUDY_NOTE) ? { note: preview.note } : {}),
    };
  }
  return out;
}
