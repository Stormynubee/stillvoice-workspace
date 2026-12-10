import { companionBackupSlice } from '../companion/schema.mjs';
import { citationOf } from './citation.mjs';
import { journalSubjectNamed, normalizeJournal } from './journal.mjs';
import { apps, createInitialState, normalizeState } from './workspace.mjs';

export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
const FILES = ['documents', 'recordings', 'wallpapers'];
const FORMAT = 'stillvoice-backup';
const digestPattern = /^[a-f0-9]{64}$/;
const idValid = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
const isRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const encoder = new TextEncoder();

export async function backupDigest(data) {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function selectSubject(data, subjectId) {
  const subject = data.journal.subjects.find(item => item.id === subjectId);
  if (!subject) throw new Error('Choose an available subject to export.');
  const entries = data.journal.entries.filter(entry => entry.subjectId === subjectId);
  const ids = kind => new Set(entries.filter(entry => entry.kind === kind).map(entry => entry.targetId));
  const fileIds = ids('file');
  const draftIds = ids('draft');
  const cardIds = ids('card');
  const cards = (data.workspace.tools?.cards ?? []).filter(card => cardIds.has(card.id));
  const matches = name => journalSubjectNamed({ subjects: [subject] }, name) !== undefined;
  const tasks = data.workspace.tasks.filter(task => matches(task.course) || draftIds.has(task.draftId));
  for (const task of tasks) if (task.draftId) draftIds.add(task.draftId);
  const byId = new Map(data.workspace.drafts.map(draft => [draft.id, draft]));
  function includeSource(record) {
    const citation = citationOf(record?.citation);
    if (citation?.type === 'file') fileIds.add(citation.id);
    if (citation?.type === 'draft') draftIds.add(citation.id);
  }
  cards.forEach(includeSource);
  for (const id of draftIds) includeSource(byId.get(id));
  const drafts = data.workspace.drafts.filter(draft => draftIds.has(draft.id));
  const labIds = ids('lab');
  const assignments = ids('assignment');
  const base = createInitialState();
  return {
    ...data, label: subject.name, recordings: [], wallpapers: [],
    documents: data.documents.filter(file => fileIds.has(file.id)),
    journal: { ...data.journal, activeSubjectId: subjectId, subjects: [subject], entries },
    workspace: {
      ...base, resumeApp: 'journal', drafts, activeDraftId: drafts[0]?.id ?? null, tasks,
      settings: { ...base.settings, language: data.workspace.settings?.language, reducedMotion: data.workspace.settings?.reducedMotion },
      tools: { cards, labEntries: (data.workspace.tools?.labEntries ?? []).filter(item => labIds.has(item.id)) },
      campus: { assignments: (data.workspace.campus?.assignments ?? []).filter(item => assignments.has(item.id) || matches(item.subject)) },
    },
  };
}

function encodeBlob(bytes) {
  let base64 = '';
  for (let index = 0; index < bytes.length; index += 0x3000) {
    base64 += btoa(String.fromCharCode(...bytes.subarray(index, index + 0x3000)));
  }
  return base64;
}

async function serialize(records) {
  const output = [];
  for (const { blob, id, name, format, title, createdAt, duration } of records) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    output.push({ id, name, format, title, createdAt, duration, mime: blob.type,
      size: bytes.length, sha256: await backupDigest(bytes), base64: encodeBlob(bytes) });
  }
  return output;
}

export async function buildBackup(snapshot, { subjectId, includeRecordings = false, companion = null, includeCompanionMemories = false } = {}) {
  const input = { ...snapshot, journal: normalizeJournal(snapshot.journal), label: 'StillVoice workspace' };
  const selected = subjectId ? selectSubject(input, subjectId)
    : { ...input, recordings: includeRecordings ? input.recordings : [] };
  const size = FILES.flatMap(key => selected[key]).reduce((total, file) => total + file.blob.size, 0);
  if (size > MAX_BACKUP_BYTES * .69) throw new Error('This backup exceeds 64 MB. Export a subject or leave out recordings.');
  const data = {
    scope: subjectId ? 'subject' : 'workspace', label: selected.label,
    workspace: validatedWorkspace(selected.workspace), journal: selected.journal,
  };
  for (const key of FILES) data[key] = await serialize(selected[key]);
  if (!subjectId && companion) {
    const slice = companionBackupSlice(companion, includeCompanionMemories === true);
    if (slice) data.companion = slice;
  }
  const payload = JSON.stringify(data);
  if (encoder.encode(payload).byteLength > MAX_BACKUP_BYTES - 512) throw new Error('This backup exceeds 64 MB.');
  return JSON.stringify({ format: FORMAT, version: 1, sha256: await backupDigest(payload), data });
}

function checkIDs(items, limit = 1500) {
  if (!Array.isArray(items) || items.length > limit) throw new Error('The backup contains an invalid record list.');
  const ids = new Set(items.map(item => item?.id));
  if (ids.size !== items.length || ![...ids].every(idValid)) throw new Error('The backup contains invalid or repeated record IDs.');
}

function validatedWorkspace(input) {
  if (!isRecord(input) || input.schema !== 1 || !isRecord(input.settings) || !isRecord(input.tools) ||
      !isRecord(input.focus) || !Array.isArray(input.tasks)) throw new Error('The backup contains an invalid workspace.');
  checkIDs(input.drafts);
  for (const draft of input.drafts) {
    if (typeof draft.title !== 'string' || typeof draft.body !== 'string' || draft.body.length > 200_000 ||
        (draft.citation && !citationOf(draft.citation))) throw new Error('The backup contains an invalid draft.');
  }
  const cards = input.tools.cards ?? [];
  checkIDs(cards, 200);
  for (const card of cards) {
    if (typeof card.front !== 'string' || typeof card.back !== 'string' ||
        (card.citation && !citationOf(card.citation))) throw new Error('The backup contains an invalid flashcard.');
  }
  checkIDs(input.tools.labEntries ?? [], 50);
  checkIDs(input.tasks);
  if (input.tasks.some(task => typeof task.title !== 'string' ||
    (task.checklist !== undefined && (!Array.isArray(task.checklist) ||
      task.checklist.some(item => typeof item !== 'string' && (!isRecord(item) || typeof item.text !== 'string')))))) {
    throw new Error('The backup contains invalid study tasks.');
  }
  if (input.campus !== undefined && !isRecord(input.campus)) throw new Error('The backup contains invalid school records.');
  for (const key of ['roster', 'classes', 'grades', 'notices', 'resources', 'alarms']) checkIDs(input.campus?.[key] ?? []);
  checkIDs(input.campus?.assignments ?? []);
  if ((input.campus?.assignments ?? []).some(item =>
    typeof item.title !== 'string' || typeof item.due !== 'string' || typeof item.checklist !== 'string')) {
    throw new Error('The backup contains an invalid assignment.');
  }
  const workspace = normalizeState(input);
  if (input.activeDraftId !== null && workspace.activeDraftId !== input.activeDraftId) {
    throw new Error('The active draft is missing from this backup.');
  }
  if (!apps.some(app => app.id === workspace.resumeApp)) workspace.resumeApp = 'journal';
  return workspace;
}

export function unavailableReferences(workspace, journal, documents) {
  const known = {
    draft: new Set(workspace.drafts.map(item => item.id)),
    file: new Set(documents.map(item => item.id)),
    card: new Set((workspace.tools?.cards ?? []).map(item => item.id)),
    lab: new Set((workspace.tools?.labEntries ?? []).map(item => item.id)),
    assignment: new Set((workspace.campus?.assignments ?? []).map(item => item.id)),
  };
  const missing = new Set();
  function check(type, id) {
    if (Object.hasOwn(known, type) && !known[type].has(id)) missing.add(JSON.stringify([type, id]));
  }
  for (const entry of journal.entries) check(entry.kind, entry.targetId);
  for (const item of [...workspace.drafts, ...(workspace.tools?.cards ?? [])]) {
    const citation = citationOf(item.citation);
    if (citation) check(citation.type, citation.id);
  }
  return [...missing].sort();
}

const formats = new Map([['pdf', 'application/pdf'], ['txt', 'text/plain'], ['md', 'text/markdown'], ['markdown', 'text/markdown']]);
function mediaType(key, file) {
  if (key === 'documents' && typeof file.name === 'string') return formats.get(file.format);
  if (key === 'wallpapers' && typeof file.name === 'string' && /^image\/(png|jpeg|webp)$/u.test(file.mime)) return file.mime;
  if (key === 'recordings' && typeof file.title === 'string' && Number.isFinite(file.duration) &&
      /^audio\/(webm|ogg|mp4|mpeg|wav)(;codecs=[\w.-]+)?$/u.test(file.mime)) return file.mime;
  return null;
}

async function decodeRecords(records, key) {
  checkIDs(records);
  const output = [];
  for (const file of records) {
    const mime = mediaType(key, file);
    if (!mime || typeof file.base64 !== 'string' || !digestPattern.test(file.sha256) ||
        !Number.isSafeInteger(file.size) || file.size < 0 || !Number.isFinite(file.createdAt)) {
      throw new Error('The backup contains invalid file metadata.');
    }
    const data = Uint8Array.from(atob(file.base64), character => character.charCodeAt(0));
    if (data.length !== file.size || await backupDigest(data) !== file.sha256) throw new Error('A file failed its checksum.');
    const { id, name, format, title, createdAt, duration, sha256 } = file;
    output.push({ id, name, format, title, createdAt, duration, sha256, blob: new Blob([data], { type: mime }) });
  }
  return output;
}

export async function readBackup(text) {
  if (typeof text !== 'string' || encoder.encode(text).byteLength > MAX_BACKUP_BYTES) throw new Error('Choose a backup up to 64 MB.');
  let envelope;
  try { envelope = JSON.parse(text); } catch { throw new Error('Choose a valid StillVoice backup.'); }
  const { format, version, sha256, data } = envelope ?? {};
  if (format !== FORMAT || version !== 1 || !isRecord(data) || !digestPattern.test(sha256) ||
      !['workspace', 'subject'].includes(data.scope) || typeof data.label !== 'string' || !data.label.trim()) {
    throw new Error('This backup format is unavailable.');
  }
  if (await backupDigest(JSON.stringify(data)) !== sha256) throw new Error('The backup checksum failed. Choose an intact copy.');
  const workspace = validatedWorkspace(data.workspace);
  const journal = normalizeJournal(data.journal);
  if (data.journal?.schema !== 1 || journal.entries.length !== data.journal.entries?.length ||
      journal.subjects.length !== data.journal.subjects?.length || journal.activeSubjectId !== data.journal.activeSubjectId) {
    throw new Error('The backup contains invalid Journal records.');
  }
  if (data.scope === 'subject' && journal.subjects.length !== 1) throw new Error('The subject backup has an invalid subject list.');
  const result = { id: sha256, label: data.label.trim().slice(0, 100), scope: data.scope, workspace, journal };
  for (const key of FILES) result[key] = await decodeRecords(data[key], key);
  result.unavailable = unavailableReferences(workspace, journal, result.documents);
  if (isRecord(data.companion)) {
    const slice = companionBackupSlice(data.companion, Array.isArray(data.companion.memories));
    if (slice) result.companion = slice;
  }
  return result;
}
