import { randomBytes, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { MAX_STUDY_INSTRUCTION, studyAction, studyId } from '../server/study-wire.mjs';
import { typedStudyRequest as typedRequest, studyReceiptMessages as receiptMessages } from './study-message.mjs';
import { STUDY_VOICE_MAX_BYTES, STUDY_VOICE_MAX_SECONDS } from './study-voice.mjs';
import { companionChatCommand, nudgeAllowed, scriptedReply, voiceAddressed } from '../src/companion/chat/commands.mjs';
import { companionPetReply } from '../src/companion/chat/reply.mjs';

const API = 'https://api.telegram.org';
const POLL_SECONDS = 25;
const FILE_TIMEOUT_MS = 8000;
const INVITE_MS = 5 * 60_000;
const CONTROL_MS = 5 * 60_000;
const FRESH_SECONDS = 120;
const NO_LONGER_CURRENT = 'That Study Bridge control is no longer current.';
const HELP = 'Send a study request as text or a short voice note. Reply to its preview with /edit <new request>, /confirm, or /cancel, or use the preview buttons. To /undo, reply to the matching confirmation.';
const FORWARD_FIELDS = [
  'forward_origin', 'forward_from', 'forward_from_chat', 'forward_from_message_id',
  'forward_signature', 'forward_sender_name', 'forward_date',
  'sender_chat', 'sender_business_bot', 'business_connection_id', 'via_bot',
];

const opaqueId = () => randomBytes(18).toString('base64url');
const offsetValue = value => Number.isSafeInteger(value) && value >= 0;
const validSize = value => Number.isSafeInteger(value) && value > 0 && value <= STUDY_VOICE_MAX_BYTES;

function telegramId(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value);
  return /^[1-9]\d{0,15}$/.test(text) && Number.isSafeInteger(Number(text)) ? text : null;
}

function privateIdentity(chat, from) {
  if (chat?.type !== 'private' || from?.is_bot !== false) return null;
  const chatId = telegramId(chat.id);
  const userId = telegramId(from.id);
  return chatId && chatId === userId ? { chatId, userId } : null;
}

function normalizeOwner(owner) {
  if (owner == null) return null;
  const chatId = telegramId(owner.chatId);
  const userId = telegramId(owner.userId);
  if (!chatId || chatId !== userId) throw new Error('Invalid Telegram owner.');
  return { chatId, userId };
}

function sameOwner(left, right) {
  return !!left && !!right && left.chatId === right.chatId && left.userId === right.userId;
}

function localMessage(message) {
  return !!message && !message.is_automatic_forward && !FORWARD_FIELDS.some(field => message[field] != null);
}

function parseCommand(text) {
  const match = /^\/([a-zA-Z]+)(?:\s+([\s\S]*))?$/.exec(text);
  return match && { name: match[1].toLowerCase(), argument: match[2]?.trim() ?? '' };
}

function filePath(path) {
  // Telegram returns relative paths such as voice/file_0.oga; no URI syntax or dot segments.
  return typeof path === 'string' && path.length <= 256
    && path.split('/').every(part => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part));
}

async function cancellable(signal, work) {
  signal.throwIfAborted();
  let abort;
  try {
    return await Promise.race([
      new Promise((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
      }),
      Promise.resolve().then(() => { signal.throwIfAborted(); return work(); }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function boundedBody(response, limit, signal) {
  const declared = response.headers.get('content-length');
  if ((declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Invalid Telegram response size.');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let complete = false;
  try {
    for (;;) {
      const { done, value } = await cancellable(signal, () => reader.read());
      if (done) {
        complete = true;
        return Buffer.concat(chunks, size);
      }
      size += value.byteLength;
      if (size > limit) throw new Error('Telegram response exceeded its limit.');
      chunks.push(value);
    }
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function previewText(preview, action, text, token) {
  const label = action.kind === 'open' ? `Open ${action.view}` : action.kind === 'capture' ? 'Save a note in Write'
    : action.kind === 'task' ? 'Create a task in Study' : `${{ start: 'Start', pause: 'Pause', resume: 'Resume' }[action.operation]} focus`;
  const clean = value => value.replace(/[\p{Cc}\p{Cf}]/gu, char => char === '\n' ? char : ' ').trim();
  const comparison = value => clean(value).replace(/\s+/g, ' ').toLowerCase();
  const current = comparison(text);
  const details = [];
  for (const [value, field] of [[action.title, 'Title'], [action.course, 'Course'], [preview.note, 'Note']]) {
    if (typeof value !== 'string' || value.length > MAX_STUDY_INSTRUCTION) continue;
    const safe = clean(value);
    if (safe && current.includes(comparison(safe))) details.push(`${field}: ${safe}`);
  }
  if (action.task) details.push('Create a linked study task.');
  if (action.minutes) details.push(`Focus timer: ${action.minutes} minutes.`);
  // Only preview details already supplied by this sender may be echoed.
  const visible = !['capture', 'task'].includes(action.kind) ||
    (action.kind !== 'capture' || details.some(line => line.startsWith('Note: '))) &&
    (!action.title || details.some(line => line.startsWith('Title: '))) &&
    (!action.course || details.some(line => line.startsWith('Course: ')));
  return { visible, text: [
    `Preview: ${label}`, ...details, '',
    visible ? 'Use the buttons, or reply here with /edit <new request>, /confirm, or /cancel.'
      : 'Review and approve this preview on the PC, or cancel it here.',
  ].join('\n').replaceAll(token, '[redacted]') };
}

function spokenRequest(text) {
  // Local ASR may omit punctuation. Only the explicit spoken capture form
  // gets punctuation restored; other requests still use the exact parser.
  if (/^ask\b/i.test(text)) return null;
  const capture = /^(save this as (?:an? )?[\p{L}\d -]{1,60}?note)\s*(?::|\bcolon\b)?\s+(.+)$/iu.exec(text);
  if (!capture) return text;
  const body = capture[2].replace(/(?<![.!?])\s+(make it a task(?: and start a [\w -]+ minutes? focus (?:session|timer))?[.!?]*)$/i, '. $1');
  return `${capture[1]}: ${body}`;
}

/**
 * Telegram long polling only. Electron owns credentials, owner persistence and IPC.
 * `saveOffset(nextOffset)` must durably complete before a given update can be routed.
 * `transcribe(oggBuffer, {signal})` returns text; `dispatch(source, v1Request)` returns the Study Bridge result.
 */
export function createStudyTelegram({
  fetchImpl = globalThis.fetch, dispatch, transcribe, saveOffset, now = Date.now, retryBaseMs = 1000,
} = {}) {
  if (typeof fetchImpl !== 'function' || typeof dispatch !== 'function' || typeof saveOffset !== 'function') {
    throw new TypeError('Telegram fetch, dispatch and saveOffset callbacks are required.');
  }
  if (!Number.isFinite(retryBaseMs) || retryBaseMs < 1 || retryBaseMs > 30_000) {
    throw new TypeError('Invalid Telegram retry interval.');
  }
  let current = null;
  let companionAsk = null;
  const running = run => !!run && current === run && !run.signal.aborted && run.state !== 'error';
  const authorized = (run, grant) => running(run) && !!grant && run.grant === grant && !grant.signal.aborted;
  const newGrant = owner => {
    const control = new AbortController();
    return { owner, control, signal: control.signal, preview: null, undo: null };
  };

  function expireInvite(run) {
    if (run.invitation?.expiresAt <= now()) run.invitation = null;
    if (run.pending?.expiresAt <= now()) run.pending = null;
  }

  async function api(run, method, data, scope = run.signal) {
    const isPoll = method === 'getUpdates';
    const signal = AbortSignal.any([run.signal, scope, AbortSignal.timeout(isPoll ? 35_000 : FILE_TIMEOUT_MS)]);
    if (run.rateUntil > Date.now() && !isPoll) throw new Error('Telegram is rate limited.');
    const response = await cancellable(signal, () => fetchImpl(`${API}/bot${run.token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data), signal, redirect: 'error',
    }));
    let envelope;
    try {
      envelope = JSON.parse((await boundedBody(response, isPoll ? 2 * 1024 * 1024 : 128 * 1024, signal)).toString('utf8'));
    } finally {
      if (response.status === 429 || envelope?.error_code === 429) limitRate(run, response, envelope);
    }
    if (!response.ok || envelope?.ok !== true) {
      if (isPoll && [401, 404].some(code => code === response.status || code === envelope?.error_code)) {
        run.state = 'error';
        run.error = 'telegram-token-rejected';
      }
      throw new Error('Telegram request failed.');
    }
    return envelope.result;
  }

  function limitRate(run, response, envelope) {
    const delay = envelope?.parameters?.retry_after ?? Number(response.headers.get('retry-after'));
    // Node timers have a signed 32-bit upper bound.
    const ms = Number.isSafeInteger(delay) && delay > 0 ? Math.min(delay * 1000, 2_147_000_000) : 1000;
    run.rateUntil = Math.max(run.rateUntil, Date.now() + ms);
  }

  async function reply(run, chatId, text, { signal = run.signal, buttons } = {}) {
    if (!running(run) || signal.aborted) return null;
    try {
      const result = await api(run, 'sendMessage', {
        chat_id: Number(chatId), text, link_preview_options: { is_disabled: true },
        ...(buttons && { reply_markup: { inline_keyboard: [buttons] } }),
      }, signal);
      return telegramId(result?.message_id);
    } catch { return null; }
  }

  function sendOwner(run, grant, text, buttons) {
    if (!authorized(run, grant)) return null;
    return reply(run, grant.owner.chatId, text, { signal: grant.signal, buttons });
  }

  async function answer(run, grant, callback, text) {
    if (!authorized(run, grant)) return;
    try {
      await api(run, 'answerCallbackQuery', { callback_query_id: callback, text }, grant.signal);
    } catch { /* The owning chat can still receive the outcome of an accepted action. */ }
  }

  function target(id, expiresAt) {
    return {
      id, nonce: opaqueId(), messageId: null,
      expiresAt: Math.min(now() + CONTROL_MS, Number.isSafeInteger(expiresAt) ? expiresAt : Infinity),
    };
  }

  function button(label, type, binding) {
    return { text: label, callback_data: `sb:${type}:${binding.nonce}` };
  }

  async function showPreview(run, grant, preview, text) {
    const action = studyAction(preview?.action);
    if (!studyId(preview?.id) || !action) return false;
    const binding = target(preview.id, preview.expiresAt);
    if (binding.expiresAt <= now()) return false;
    grant.preview = binding;
    const formatted = previewText(preview, action, text, run.token);
    binding.confirmable = formatted.visible;
    binding.messageId = await sendOwner(run, grant, formatted.text, [
      ...(formatted.visible ? [button('Confirm', 'confirm', binding)] : []), button('Cancel', 'cancel', binding),
    ]);
    return true;
  }

  async function showConfirmation(run, grant, undoId, message) {
    const receipt = receiptMessages.has(message) ? message : 'Confirmed.';
    if (!studyId(undoId)) {
      await sendOwner(run, grant, receipt);
      return;
    }
    const binding = target(undoId);
    grant.undo = binding;
    binding.messageId = await sendOwner(run, grant,
      `${receipt} Use Undo or reply to this confirmation with /undo.`, [button('Undo', 'undo', binding)]);
    if (!binding.messageId && grant.undo === binding) grant.undo = null;
  }

  async function route(run, grant, request) {
    if (!authorized(run, grant)) return;
    const isPreview = request.type === 'propose' || request.type === 'replace';
    const previous = grant.preview;
    if (request.type === 'undo') grant.undo = null;
    else if (!isPreview) grant.preview = null;
    let result;
    try {
      result = await dispatch(`telegram:${grant.owner.userId}`, request);
    } catch { /* Never re-emit exception messages or arbitrary router output. */ }
    if (!authorized(run, grant)) return;
    if (result?.ok !== true) {
      if (result?.error === 'pending') {
        await sendOwner(run, grant, 'Confirm, edit, or cancel the current preview first.');
      } else {
        await sendOwner(run, grant, 'Study Bridge could not complete that request. Check the preview or try again on the PC.');
      }
    } else if (isPreview) {
      if (previous === grant.preview) grant.preview = null;
      if (!result.preview) {
        if (result.undoId && request.action?.kind === 'low-stim') await showConfirmation(run, grant, result.undoId, result.message);
        else await sendOwner(run, grant, receiptMessages.has(result.message) ? result.message : 'Request completed. No confirmation is needed.');
      } else if (!(await showPreview(run, grant, result.preview, [request.text, request.note].filter(Boolean).join('\n')))) {
        await sendOwner(run, grant, 'No confirmable preview was returned. Check Study Bridge on the PC.');
      }
    } else if (request.type === 'confirm') {
      await showConfirmation(run, grant, result.undoId, result.message);
    } else {
      await sendOwner(run, grant, request.type === 'cancel' ? 'Canceled.' : 'Undone.');
    }
  }

  async function routeText(run, grant, message, text) {
    if (text.startsWith('/')) {
      const companion = companionChatCommand(text, {
        prefix: '/', at: now(), recent: grant.companionRecent || [], pauseUntil: run.rateUntil || 0,
      });
      if (companion?.handled && companion.op === 'low-stim') {
        grant.companionRecent = companion.recent;
        await route(run, grant, { v: 1, type: 'propose', action: { kind: 'low-stim', on: true } });
        return;
      }
      if (companion?.handled) {
        grant.companionRecent = companion.recent;
        if (companion.nudges === true || companion.nudges === false) grant.nudges = companion.nudges && !companion.night;
        let body = companion.text;
        if (companion.kind === 'reply') {
          const answered = await companionPetReply({
            message: companion.message, ai: run.messagingAi === true, ask: companionAsk, turns: grant.companionTurns || [],
          });
          grant.companionTurns = answered.turns;
          body = answered.text;
        }
        await sendOwner(run, grant, body);
        return;
      }
      const command = parseCommand(text);
      if (!command || !['edit', 'confirm', 'cancel', 'undo'].includes(command.name)) {
        await sendOwner(run, grant, HELP);
        return;
      }
      const { name, argument } = command;
      const binding = name === 'undo' ? grant.undo : grant.preview;
      const replyTo = telegramId(message.reply_to_message?.message_id);
      const viaReply = !!replyTo && replyTo === binding?.messageId;
      const matches = name === 'edit' ? viaReply && argument && argument.length <= MAX_STUDY_INSTRUCTION
        : (!argument || binding?.id === argument) && (replyTo ? viaReply : !!argument);
      if (!binding?.messageId || binding.expiresAt <= now() || !matches || name === 'confirm' && !binding.confirmable) {
        await sendOwner(run, grant, `${NO_LONGER_CURRENT} ${HELP}`);
        return;
      }
      await route(run, grant, name === 'edit'
        ? typedRequest(argument, binding.id) : { v: 1, type: name, id: binding.id });
      return;
    }
    await route(run, grant, typedRequest(text));
  }

  async function routeVoice(run, grant, voice) {
    if (typeof transcribe !== 'function') {
      await sendOwner(run, grant, 'Voice is unavailable. Send your study request as text.');
      return;
    }
    if (!Number.isInteger(voice.duration) || voice.duration < 0 || voice.duration > STUDY_VOICE_MAX_SECONDS
      || (voice.file_size !== undefined && !validSize(voice.file_size))
      || typeof voice.file_id !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(voice.file_id)) {
      await sendOwner(run, grant, 'Send an Ogg Opus voice note no longer than 15 seconds and no larger than 512 KiB.');
      return;
    }
    let text;
    try {
      const info = await api(run, 'getFile', { file_id: voice.file_id }, grant.signal);
      if (!authorized(run, grant)) return;
      if (!filePath(info?.file_path) || (info.file_size !== undefined && !validSize(info.file_size))) {
        throw new Error('Invalid Telegram file.');
      }
      const signal = AbortSignal.any([run.signal, grant.signal, AbortSignal.timeout(FILE_TIMEOUT_MS)]);
      const response = await cancellable(signal, () => fetchImpl(`${API}/file/bot${run.token}/${info.file_path}`, {
        signal, redirect: 'error',
      }));
      if (!response.ok) {
        if (response.status === 429) limitRate(run, response);
        void response.body?.cancel().catch(() => {});
        throw new Error('Could not download Telegram voice.');
      }
      const bytes = await boundedBody(response, STUDY_VOICE_MAX_BYTES, signal);
      if (!bytes.length || !authorized(run, grant)) return;
      const transcriptionSignal = AbortSignal.any([run.signal, grant.signal, AbortSignal.timeout(30_000)]);
      const result = await cancellable(transcriptionSignal, () => transcribe(bytes, { signal: transcriptionSignal }));
      if (typeof result === 'string' && voiceAddressed(result)) {
        if (!authorized(run, grant)) return;
        await sendOwner(run, grant, `Transcript: ${result.trim().slice(0, 500)}\n\n${scriptedReply(result)}`);
        return;
      }
      if (typeof result === 'string') text = spokenRequest(result.trim());
    } catch { /* Never return file paths, URLs, recognizer diagnostics or content from failed audio. */ }
    if (!authorized(run, grant)) return;
    if (!text || text.length > MAX_STUDY_INSTRUCTION || text.includes(run.token)) {
      await sendOwner(run, grant, 'Could not transcribe that voice note. Try a short recording or send text.');
      return;
    }
    await route(run, grant, { v: 1, type: 'propose', text });
  }

  function isFresh(run, seconds) {
    const currentTime = Math.floor(now() / 1000);
    return Number.isSafeInteger(seconds) && seconds > run.rejectThrough
      && seconds >= currentTime - FRESH_SECONDS && seconds <= currentTime + 5;
  }

  async function handle(run, update) {
    if (update.message && !update.callback_query) {
      const message = update.message;
      const identity = privateIdentity(message.chat, message.from);
      if (!identity || !localMessage(message) || !isFresh(run, message.date)) return;
      const text = typeof message.text === 'string' ? message.text.trim() : '';
      const grant = run.grant;
      if (!grant) {
        expireInvite(run);
        const invite = run.invitation;
        const match = /^\/(?:start|pair)\s+([a-zA-Z0-9_-]{16})$/.exec(text);
        if (!invite || run.pending || !match
          || !timingSafeEqual(Buffer.from(match[1]), Buffer.from(invite.code))) return;
        run.invitation = null;
        run.pending = { ...identity, requestId: opaqueId(), expiresAt: invite.expiresAt };
        await reply(run, identity.chatId, 'Pairing requested. Approve this Telegram account on your PC.');
      } else if (sameOwner(identity, grant.owner) && authorized(run, grant)) {
        if (text && !text.includes(run.token)) {
          if (text.length <= MAX_STUDY_INSTRUCTION || text.startsWith('/')) await routeText(run, grant, message, text);
          else await sendOwner(run, grant, 'That request is too long. Send a shorter study request.');
        }
        else if (message.voice && typeof message.voice === 'object') await routeVoice(run, grant, message.voice);
      }
      return;
    }
    const query = update.callback_query;
    const grant = run.grant;
    if (!authorized(run, grant) || update.message || !query || !localMessage(query.message)
      || !sameOwner(privateIdentity(query.message?.chat, query.from), grant.owner)
      || typeof query.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(query.id)) return;
    const action = typeof query.data === 'string' && /^sb:(confirm|cancel|undo):([A-Za-z0-9_-]{24})$/.exec(query.data);
    const binding = action?.[1] === 'undo' ? grant.undo : grant.preview;
    // Callback queries have no timestamp; a run-bound, expiring nonce and exact bot message bind them.
    if (!action || !binding?.messageId || binding.nonce !== action[2] || binding.expiresAt <= now()
      || action[1] === 'confirm' && !binding.confirmable
      || !query.message.date || telegramId(query.message.message_id) !== binding.messageId) {
      await answer(run, grant, query.id, NO_LONGER_CURRENT);
      return;
    }
    // The effect takes priority over an acknowledgement; an expired Telegram callback can still be valid here.
    const ack = answer(run, grant, query.id, 'Received.');
    await route(run, grant, { v: 1, type: action[1], id: binding.id });
    await ack;
  }

  async function poll(run) {
    let failures = 0;
    while (running(run)) {
      try {
        if (run.rateUntil > Date.now()) {
          run.state = 'retrying';
          run.error = 'telegram-rate-limited';
          await sleep(run.rateUntil - Date.now(), undefined, { signal: run.signal });
        }
        const updates = await api(run, 'getUpdates', {
          offset: run.offset, timeout: POLL_SECONDS, limit: 25, allowed_updates: ['message', 'callback_query'],
        });
        if (!Array.isArray(updates)) throw new Error('Invalid Telegram update batch.');
        run.state = 'polling';
        run.error = null;
        const ordered = updates.filter(update => offsetValue(update?.update_id) && update.update_id < Number.MAX_SAFE_INTEGER)
          .sort((a, b) => a.update_id - b.update_id);
        for (const update of ordered) {
          if (!running(run)) return;
          if (update.update_id < run.offset) continue;
          const next = update.update_id + 1;
          try {
            await saveOffset(next);
          } catch {
            run.error = 'offset-save-failed';
            throw new Error('Telegram offset could not be saved.');
          }
          run.offset = next;
          if (!running(run)) return;
          await handle(run, update);
        }
        failures = 0;
      } catch {
        if (!running(run)) return;
        run.state = 'retrying';
        run.error ??= run.rateUntil > Date.now() ? 'telegram-rate-limited' : 'telegram-unavailable';
        const delay = Math.min(30_000, retryBaseMs * 2 ** Math.min(failures++, 10));
        await sleep(delay, undefined, { signal: run.signal }).catch(() => {});
      }
    }
  }

  return {
    invalidate() {
      const run = current;
      if (!run?.grant) return;
      const owner = run.grant.owner;
      run.grant.control.abort();
      run.grant = newGrant(owner);
      run.rejectThrough = Math.max(run.rejectThrough, Math.floor(now() / 1000));
    },
    /** `enabledAt` is an optional epoch-millisecond cutoff. Prior to this launch is always excluded. */
    start({ token, offset = 0, owner = null, enabledAt } = {}) {
      if (current) throw new Error('Stop Telegram before starting another poll.');
      if (typeof token !== 'string' || !/^\d{1,20}:[A-Za-z0-9_-]{1,100}$/.test(token)) {
        throw new Error('Invalid Telegram bot token.');
      }
      if (!offsetValue(offset) || (enabledAt !== undefined && !offsetValue(enabledAt))) {
        throw new Error('Invalid Telegram configuration.');
      }
      const identity = normalizeOwner(owner);
      const control = new AbortController();
      current = {
        token, offset, control, signal: control.signal, grant: identity ? newGrant(identity) : null,
        rejectThrough: Math.floor(Math.max(now(), enabledAt ?? 0) / 1000),
        state: 'polling', error: null, rateUntil: 0, invitation: null, pending: null,
      };
      current.loop = poll(current);
    },
    /** Abort network/voice work and drain the checkpoint/dispatch already in progress. */
    async stop() {
      const run = current;
      if (!run) return;
      run.grant?.control.abort();
      run.control.abort();
      try { await run.loop; }
      finally { if (current === run) current = null; }
    },
    /** A local-only, one-use invitation. Regenerating invalidates a prior pending approval. */
    invite() {
      const run = current;
      if (!running(run) || run.grant) return null;
      run.pending = null;
      run.invitation = { code: randomBytes(12).toString('base64url'), expiresAt: now() + INVITE_MS };
      return { ...run.invitation };
    },
    pending() {
      const run = current;
      if (!running(run)) return null;
      expireInvite(run);
      return run.pending && { ...run.pending };
    },
    /** Approve the exact pending request on the PC. Returns the identity to persist, or null. */
    approve(requestId) {
      const run = current;
      if (!running(run) || run.grant) return null;
      expireInvite(run);
      if (!run.pending || requestId !== run.pending.requestId) return null;
      const { chatId, userId } = run.pending;
      run.pending = null;
      run.rejectThrough = Math.max(run.rejectThrough, Math.floor(now() / 1000));
      run.grant = newGrant({ chatId, userId });
      return { chatId, userId };
    },
    /** Invalidate approval, candidates and controls immediately without stopping polling. */
    revoke() {
      const run = current;
      if (!run) return false;
      const changed = !!(run.grant || run.invitation || run.pending);
      run.grant?.control.abort();
      run.grant = run.invitation = run.pending = null;
      run.messagingAi = false;
      return changed;
    },
    setMessaging(on) {
      if (current) current.messagingAi = on === true;
      return on === true;
    },
    setCompanionAsk(ask) { companionAsk = ask; },
    noteFocusEnded({ dnd = false } = {}) {
      const run = current;
      const grant = run?.grant;
      if (!authorized(run, grant)) return false;
      if (!nudgeAllowed({ enabled: grant.nudges === true, sentToday: grant.nudgeCount || 0, at: now(), dnd })) return false;
      grant.nudgeCount = (grant.nudgeCount || 0) + 1;
      void sendOwner(run, grant, 'Focus ended. A calm breath is here if you want it.');
      return true;
    },
    /** Relay exact PC-side resolution to the owning DM without echoing PC-originated text. */
    async publish(source, id, result) {
      const run = current;
      const grant = run?.grant;
      if (!authorized(run, grant) || source !== `telegram:${grant.owner.userId}` || result?.ok !== true) return false;
      if (grant.undo?.id === id) {
        grant.undo = null;
        await sendOwner(run, grant, 'The note and linked task were undone on the PC. The timer was not changed.');
        return true;
      }
      if (!grant.preview || grant.preview.id !== id) return false;
      grant.preview = null;
      if (result.preview) {
        // A PC edit may contain notes that were never sent in this DM. Follow the
        // replacement ID for a later receipt but require review and approval on the PC.
        if (studyId(result.preview.id)) grant.preview = target(result.preview.id, result.preview.expiresAt);
        await sendOwner(run, grant, 'The PC updated this preview. Review it on the PC.');
      } else if (studyId(result.undoId)) {
        await showConfirmation(run, grant, result.undoId, result.message);
      } else {
        await sendOwner(run, grant, receiptMessages.has(result.message) ? result.message : 'This preview was resolved on the PC.');
      }
      return true;
    },
    status() {
      const run = current;
      if (!run || run.signal.aborted) return { state: 'stopped', owner: null, offset: null, error: null };
      return { state: run.state, owner: run.grant ? { ...run.grant.owner } : null, offset: run.offset, error: run.error };
    },
  };
}
