import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  applyAttendanceMark, findRoll, localAttendanceDay, migrateCampusAttendance, projectAttendance, rosterConflicts,
} from '../src/core/attendance.mjs';
import { MATCH_COSINE, cosine, meanTemplate, recallStudent } from './attendance-geometry.mjs';

const PASSPHRASE = /^[\s\S]{8,128}$/;
const ATTEMPT_MS = 8_000;
const ENROLL_FRAMES = 3;

function verifierFor(passphrase, salt = randomBytes(16)) {
  return {
    salt: salt.toString('base64'),
    hash: scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('base64'),
  };
}

function matches(passphrase, verifier) {
  if (!verifier || typeof passphrase !== 'string' || !PASSPHRASE.test(passphrase)) return false;
  const expected = Buffer.from(verifier.hash, 'base64');
  const actual = scryptSync(passphrase, Buffer.from(verifier.salt, 'base64'), expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function frame(input) {
  const width = input?.width;
  const height = input?.height;
  const bytes = width * height * 4;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 160 || height < 160 || width > 1280 || height > 1280 || bytes > 1280 * 720 * 4) return null;
  const data = input.data;
  if (data instanceof ArrayBuffer && data.byteLength === bytes) return { width, height, rgba: new Uint8Array(data) };
  if (ArrayBuffer.isView(data) && data.byteLength === bytes) return { width, height, rgba: new Uint8Array(data.buffer, data.byteOffset, bytes) };
  return null;
}

export async function createAttendanceHost({
  directory, safeStorage, recognize = null, now = Date.now, today = () => localAttendanceDay(), platform = process.platform,
}) {
  const file = join(directory, 'attendance.json');
  let value = {};
  try { value = JSON.parse(await readFile(file, 'utf8')); } catch { value = {}; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) value = {};
  value.marks ??= {};
  value.templates ??= {};
  value.people ??= [];
  value.ambiguous ??= [];
  let queue = Promise.resolve();
  let unlocked = false;
  let roster = [];
  let kiosk = null;
  let attempt = null;
  let enrollment = null;
  const secure = () => Boolean(safeStorage?.isEncryptionAvailable?.() &&
    (platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text'));

  function persist(patch) {
    const task = queue.then(async () => {
      const next = { ...value, ...patch };
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true });
        await rename(temporary, file);
        value = next;
      } finally { await rm(temporary, { force: true }).catch(() => {}); }
    });
    queue = task.catch(() => {});
    return task;
  }

  function status() {
    return {
      secure: secure(), models: typeof recognize === 'function', configured: Boolean(value.verifier), unlocked,
      today: today(), ambiguous: value.ambiguous, enrolled: Object.keys(value.templates),
      kiosk: kiosk ? { className: kiosk.className, day: kiosk.day } : null,
      marks: projectAttendance(value.marks),
    };
  }
  function staff() { return unlocked ? null : { ok: false, message: 'Unlock attendance on this PC first.' }; }
  function clearAttempt() { attempt = null; }
  function guidance(seen) {
    if (seen?.faces > 1 || seen?.reason === 'many') return 'Only one person should stand in front of the camera.';
    if (seen?.reason === 'far') return 'Move a little closer.';
    return 'Move into the light and face the camera.';
  }
  function sameClass(student, className) {
    return student.className.trim().toLowerCase() === String(className ?? '').trim().toLowerCase();
  }
  function namedStudent(studentId) {
    return roster.find(student => student.id === studentId) ?? null;
  }
  function decryptTemplate(encoded) {
    if (!secure() || typeof encoded !== 'string') return null;
    try {
      const parsed = JSON.parse(safeStorage.decryptString(Buffer.from(encoded, 'base64')));
      return Array.isArray(parsed?.vector) && parsed.vector.length === 128 ? parsed.vector : null;
    } catch { return null; }
  }
  function templateFor(id) {
    return decryptTemplate(value.templates[id]);
  }
  async function seenFace(input) {
    if (!recognize) return { ok: false, message: 'Face recognition is available on the Windows app with its local face models.' };
    const image = frame(input);
    if (!image) return { ok: false, code: 'camera', message: 'The camera frame could not be read.' };
    let seen = null;
    try { seen = await recognize(image.rgba, image.width, image.height); } catch { seen = null; }
    if (!seen || seen.faces !== 1 || seen.embedding?.length !== 128) return { ok: true, code: 'guidance', message: guidance(seen) };
    const width = image.width;
    const height = image.height;
    const region = seen.region;
    const face = region ? {
      x: region.x / width, y: region.y / height, w: region.width / width, h: region.height / height,
      points: (seen.landmarks ?? []).map(point => [point[0] / width, point[1] / height]),
    } : null;
    return { ok: true, embedding: seen.embedding, face };
  }
  function encryptText(text) {
    return safeStorage.encryptString(text).toString('base64');
  }
  function decryptText(encoded) {
    if (typeof encoded !== 'string' || !encoded) return '';
    try { return safeStorage.decryptString(Buffer.from(encoded, 'base64')); } catch { return ''; }
  }
  function personRecord(person) {
    return { id: person.id, name: person.name, portrait: decryptText(person.portrait) };
  }
  function knownFaces(embedding) {
    const people = (value.people ?? []).flatMap(person => {
      const vector = decryptTemplate(person.template);
      return vector && person.name ? [{ id: person.id, name: person.name, roll: '', score: cosine(vector, embedding) }] : [];
    });
    return recallStudent(people);
  }

  async function handle(kind, input, role) {
    if (role === 'kiosk' && !['kioskStatus', 'kioskBegin', 'kioskFrame', 'kioskCancel'].includes(kind)) return { ok: false, message: 'This check-in screen cannot change settings.' };
    if (role !== 'kiosk' && ['kioskBegin', 'kioskFrame', 'kioskCancel'].includes(kind)) return { ok: false, message: 'Use the check-in screen for a student scan.' };
    switch (kind) {
      case 'status': return status();
      case 'setup': {
        if (!secure()) return { ok: false, message: 'Secure storage is unavailable. Manual attendance still works.' };
        if (value.verifier || !PASSPHRASE.test(input?.passphrase ?? '')) return { ok: false, message: 'Use a passphrase of 8 to 128 characters.' };
        await persist({ verifier: verifierFor(input.passphrase) });
        unlocked = true;
        return { ok: true, ...status() };
      }
      case 'unlock':
        if (!matches(input?.passphrase, value.verifier)) return { ok: false, message: 'That passphrase did not match.' };
        unlocked = true;
        return { ok: true, ...status() };
      case 'lock':
        unlocked = false; kiosk = null; clearAttempt(); enrollment = null;
        return { ok: true, ...status() };
      case 'sync': {
        const migrated = migrateCampusAttendance({ roster: input?.roster, attendance: value.migrated ? {} : input?.attendance });
        roster = Array.isArray(input?.roster) ? input.roster : [];
        const ids = new Set(roster.map(student => student.id));
        const templates = Object.fromEntries(Object.entries(value.templates).filter(([id]) => ids.has(id)));
        await persist({
          migrated: true, ambiguous: rosterConflicts(roster), templates,
          marks: value.migrated ? value.marks : migrated.marks,
        });
        return { ok: true, ...status() };
      }
      case 'mark':
      case 'markAll': {
        const denied = staff();
        if (denied) return denied;
        const day = input?.day;
        const entries = kind === 'mark' ? [[input?.studentId, input?.status || null]]
          : (input?.studentIds ?? []).filter(id => !value.marks[day]?.[id]).map(id => [id, 'present']);
        let marks = value.marks;
        for (const [studentId, markStatus] of entries) {
          const applied = applyAttendanceMark(marks, { day, studentId, status: markStatus, source: 'staff', at: now() });
          if (applied.result === 'invalid') return { ok: false, message: 'Choose a valid attendance date and student.' };
          marks = applied.marks;
        }
        await persist({ marks });
        return { ok: true, ...status() };
      }
      case 'removeTemplate': {
        const denied = staff();
        if (denied) return denied;
        const templates = { ...value.templates };
        delete templates[input?.studentId];
        await persist({ templates });
        return { ok: true, ...status() };
      }
      case 'enrollStart': {
        const denied = staff();
        if (denied || !recognize || !secure()) return denied ?? { ok: false, message: 'Face enrollment is not available on this PC.' };
        if (!roster.some(student => student.id === input?.studentId)) return { ok: false, message: 'Add the student to the class roster first.' };
        enrollment = { id: randomUUID(), studentId: input.studentId, vectors: [], expires: now() + 30_000 };
        return { ok: true, enrollmentId: enrollment.id };
      }
      case 'enrollFrame':
      case 'enrollFinish':
      case 'enrollCancel': {
        const denied = staff();
        if (denied) return denied;
        if (!enrollment || enrollment.id !== input?.enrollmentId || enrollment.expires <= now()) {
          enrollment = null;
          return { ok: false, message: 'Start enrollment again.' };
        }
        if (kind === 'enrollCancel') { enrollment = null; return { ok: true, ...status() }; }
        if (kind === 'enrollFrame') {
          const image = frame(input);
          if (!image) return { ok: false, message: 'The camera frame could not be read.' };
          let seen = null;
          try { seen = await recognize(image.rgba, image.width, image.height); } catch { seen = null; }
          const accepted = seen?.faces === 1 && seen.embedding?.length === 128;
          if (accepted) enrollment.vectors.push(Array.from(seen.embedding));
          return { ok: true, captured: enrollment.vectors.length, needed: ENROLL_FRAMES, message: accepted ? '' : guidance(seen) };
        }
        if (enrollment.vectors.length < ENROLL_FRAMES) return { ok: false, message: 'Capture a clear, single face before saving enrollment.' };
        const vector = meanTemplate(enrollment.vectors.slice(-ENROLL_FRAMES));
        const encrypted = safeStorage.encryptString(JSON.stringify({ v: 1, model: 'sface-2021dec', vector: Array.from(vector) })).toString('base64');
        const studentId = enrollment.studentId;
        const student = namedStudent(studentId);
        enrollment = null;
        await persist({ templates: { ...value.templates, [studentId]: encrypted } });
        return { ok: true, ...status(), message: `Face saved for ${student?.name ?? 'this student'}.` };
      }
      case 'kioskStatus':
        return kiosk && unlocked ? { ok: true, className: kiosk.className, day: kiosk.day } : { ok: false, message: 'Ask a teacher to start check-in.' };
      case 'kioskStart': {
        const denied = staff();
        if (denied) return denied;
        if (platform !== 'win32' || !recognize) return { ok: false, message: 'Face check-in is available on the Windows app with its local face models.' };
        if (input?.day !== today()) return { ok: false, message: 'Face check-in is only available for today. Use manual attendance for another date.' };
        if (!roster.some(student => student.className === input?.className)) return { ok: false, message: 'Choose a class with students first.' };
        kiosk = { className: input.className, day: input.day };
        clearAttempt();
        return { ok: true, ...status() };
      }
      case 'kioskStop':
        kiosk = null; clearAttempt();
        return { ok: true, ...status() };
      case 'kioskBegin': {
        if (!kiosk || !unlocked) return { ok: false, code: 'closed', message: 'Ask a teacher to start check-in.' };
        if (kiosk.day !== today()) { kiosk = null; return { ok: false, code: 'closed', message: 'Check-in has ended for today.' }; }
        const student = findRoll(roster, kiosk.className, input?.roll);
        const conflict = value.ambiguous.some(item => item.ids.includes(student?.id));
        if (!student || conflict || !templateFor(student.id)) return { ok: false, code: 'ask', message: 'Ask a teacher to record attendance.' };
        attempt = { id: randomUUID(), studentId: student.id, expires: now() + ATTEMPT_MS, frames: 0 };
        return { ok: true, attemptId: attempt.id };
      }
      case 'kioskFrame': {
        if (!attempt || attempt.id !== input?.attemptId || attempt.expires <= now() || attempt.frames >= 12) {
          clearAttempt();
          return { ok: false, code: 'ask', message: 'Ask a teacher to record attendance.' };
        }
        const image = frame(input);
        if (!image) return { ok: false, code: 'camera', message: 'The camera frame could not be read. Try again.' };
        attempt.frames += 1;
        let seen = null;
        try { seen = await recognize(image.rgba, image.width, image.height); } catch { seen = null; }
        if (!seen || seen.faces !== 1 || seen.embedding?.length !== 128) return { ok: true, code: 'guidance', message: guidance(seen) };
        const saved = templateFor(attempt.studentId);
        if (!saved || cosine(saved, seen.embedding) < MATCH_COSINE) {
          if (attempt.frames >= 12) { clearAttempt(); return { ok: false, code: 'ask', message: 'Ask a teacher to record attendance.' }; }
          return { ok: true, code: 'guidance', message: 'Hold still and try once more.' };
        }
        const applied = applyAttendanceMark(value.marks, { day: kiosk.day, studentId: attempt.studentId, status: 'present', source: 'kiosk', at: now() });
        const student = namedStudent(attempt.studentId);
        clearAttempt();
        if (applied.result === 'blocked') return { ok: false, code: 'recorded', message: 'A teacher already recorded this attendance.' };
        if (applied.result === 'saved') await persist({ marks: applied.marks });
        const named = student ? `${student.name} · ${student.roll}` : '';
        return {
          ok: true, code: applied.result === 'unchanged' ? 'already' : 'checked-in', name: student?.name, roll: student?.roll,
          message: applied.result === 'unchanged' ? `${named || 'This student'} is already checked in.` : `${named || 'Checked in.'}`,
        };
      }
      case 'recall': {
        const denied = staff();
        if (denied) return denied;
        if (!recognize) return { ok: false, message: 'Face recall is available on the Windows app with its local face models.' };
        const image = frame(input);
        if (!image) return { ok: false, code: 'camera', message: 'The camera frame could not be read.' };
        let seen = null;
        try { seen = await recognize(image.rgba, image.width, image.height); } catch { seen = null; }
        if (!seen || seen.faces !== 1 || seen.embedding?.length !== 128) return { ok: true, code: 'guidance', message: guidance(seen) };
        const candidates = roster.filter(student => sameClass(student, input?.className)).flatMap(student => {
          const vector = templateFor(student.id);
          return vector ? [{ id: student.id, name: student.name, roll: student.roll, score: cosine(vector, seen.embedding) }] : [];
        });
        const match = recallStudent(candidates);
        if (!match) return { ok: true, code: 'unknown', message: 'Not recognized' };
        return { ok: true, code: 'named', name: match.name, roll: match.roll, message: `${match.name} · ${match.roll}` };
      }
      case 'greet':
      case 'remember': {
        if (!secure()) return { ok: false, message: 'Secure storage is unavailable.' };
        const seen = await seenFace(input);
        if (!seen.embedding) return seen;
        const spoken = String(input?.name ?? '').replace(/^my name is\s+/i, '').trim().slice(0, 80);
        if (kind === 'remember') {
          if (spoken.length < 2) return { ok: false, message: 'Tell me your name.' };
          const matched = knownFaces(seen.embedding);
          const encrypted = safeStorage.encryptString(JSON.stringify({ v: 1, model: 'sface-2021dec', vector: Array.from(seen.embedding) })).toString('base64');
          const portrait = typeof input?.portrait === 'string' && input.portrait.startsWith('data:image/jpeg') && input.portrait.length < 180_000
            ? encryptText(input.portrait) : (value.people ?? []).find(person => person.id === matched?.id)?.portrait ?? '';
          const people = (value.people ?? []).filter(person => person.id !== matched?.id && person.name.toLowerCase() !== spoken.toLowerCase());
          const saved = { id: matched?.id ?? randomUUID(), name: spoken, template: encrypted, portrait };
          people.push(saved);
          await persist({ people });
          return { ok: true, code: 'named', name: spoken, message: `This is ${spoken}.`, face: seen.face, portrait: decryptText(portrait), people: people.map(personRecord) };
        }
        const match = knownFaces(seen.embedding);
        if (!match) return { ok: true, code: 'unknown', message: 'Tell me your name.', face: seen.face };
        const person = (value.people ?? []).find(item => item.id === match.id);
        return { ok: true, code: 'named', name: match.name, message: `This is ${match.name}.`, face: seen.face, portrait: decryptText(person?.portrait) };
      }
      case 'kioskCancel':
        if (attempt?.id === input?.attemptId) clearAttempt();
        return { ok: true };
      default: return { ok: false, message: 'This attendance action is not available.' };
    }
  }

  return { handle, status, close: () => { kiosk = null; clearAttempt(); enrollment = null; } };
}
