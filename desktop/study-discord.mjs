import { randomBytes, timingSafeEqual } from 'node:crypto';
import { MAX_STUDY_INSTRUCTION, studyAction, studyId, studyRequest } from '../server/study-wire.mjs';
import { discordVoiceAttachment, downloadDiscordVoice } from './study-discord-voice.mjs';
import { studyReceiptMessages, typedStudyRequest } from './study-message.mjs';
import { COMPANION_HELP, COMPANION_PNG_BASE64, companionAiReply, companionChatCommand, messagingPayload, nudgeAllowed, scriptedReply, voiceAddressed } from '../src/companion/chat/commands.mjs';
import { safetyMatch } from '../src/companion/safety/check.mjs';

const DISCORD_EPOCH = 1420070400000n;
const FRESH_MS = 60_000;
const INVITE_MS = 5 * 60_000;
const UNDO_MS = 5 * 60_000;
const MAX_SEEN = 512;
const MAX_WAITING = 12;
const SEND_TIMEOUT = 10_000;
const VOICE_TIMEOUT = 45_000;
const DM = 1;
const REPLY = 19;
const SUPPRESS_EMBEDS = 4;
const IS_VOICE_MESSAGE = 1 << 13;
const HELP = [
  'Study Bridge commands (any capitalization):',
  '• `Open Study`, `Open Write`, `Open Focus`',
  '• `Create a Science task: Review chapter 3`',
  '• `Save a Science note as a task: Compare evaporation`',
  '• `Start a 10-minute focus timer`, `Pause Focus timer`, `Resume Focus timer`',
  '• `!mode` shows your current mode; `!review <request>` asks for a preview.',
  '• Use Discord’s Reply on a preview for `!confirm`, `!edit <request>`, or `!cancel`; reply to a capture receipt with `!undo`.',
  'Use the phone keyboard mic for text, or send a Discord voice note (up to 15 seconds) for review.',
].join('\n');
const newCode = () => randomBytes(12).toString('base64url');
const pairCode = text => /^!pair\s+([\w-]{16})$/i.exec(text)?.[1];
const id = value => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn;
export const isDiscordStudyToken = value => typeof value === 'string' && value.length <= 256
  && /^[\w-]{16,}\.[\w-]{5,}\.[\w-]{16,}$/.test(value);
const username = value => typeof value === 'string' && value.trim().length >= 2 && value.length <= 32
  && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value) ? value.trim() : null;
const receipt = (result, fallback) => studyReceiptMessages.has(result?.message) ? result.message : fallback;
const makeClient = async () => (await import('./study-discord-client.mjs')).createDiscordClient();
const closeClient = async client => { try { await client?.destroy(); } catch { /* Do not expose client diagnostics. */ } };

async function boundedDiscordCall(operation) {
  let timer;
  try {
    return await Promise.race([
      operation(),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), SEND_TIMEOUT); }),
    ]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

function ownerOf(value) {
  return id(value?.userId) && id(value?.channelId)
    ? { userId: value.userId, channelId: value.channelId, username: username(value.username) } : null;
}

const directChannel = (channel, peer) => channel?.type === DM && channel.id === peer.channelId
  && (!channel.recipientId || channel.recipientId === peer.userId);

function incoming(message, resolveChannel) {
  const { author, channel, channelId, guildId, webhookId, system, type, reference, content } = message;
  if (guildId != null || webhookId != null || system || author?.bot || author?.system ||
    (type !== 0 && type !== REPLY) || reference?.type === 1 || message.messageSnapshots?.size ||
    !id(author?.id) || !id(channelId) || !id(message.id) || typeof content !== 'string' ||
    content.length > MAX_STUDY_INSTRUCTION) return null;
  const peer = { userId: author.id, channelId, username: username(author.username) };
  if (!directChannel(channel, peer) && !resolveChannel) return null;
  const text = content.trim();
  const flagBits = message.flags?.bitfield ?? message.flags;
  const voice = Number.isSafeInteger(flagBits) && Boolean(flagBits & IS_VOICE_MESSAGE);
  if ((!text && !voice) || (text && voice)) return null;
  const replyTo = type === REPLY && reference?.channelId === channelId && !reference.guildId && id(reference.messageId)
    ? reference.messageId : null;
  return {
    id: message.id, time: Number((BigInt(message.id) >> 22n) + DISCORD_EPOCH),
    peer, text, replyTo, channel, resolveChannel, voice,
    attachment: voice ? discordVoiceAttachment(message) : null,
  };
}

const normalized = text => text.replace(/\s+/g, ' ').trim();
const escaped = text => text.replace(/[\\`*_~|<>\[\]#]/g, '\\$&')
  .replace(/(^|\n)([+-]|\d+\.)(?= )/g, '$1\\$2');
const echoSafe = (value, secrets) => typeof value === 'string' && value &&
  !/[\p{Cf}\p{Cs}\x00-\x08\x0b-\x1f\x7f]/u.test(value) && !secrets.some(secret => value.includes(secret));

function formatPreview(preview, text, secrets, transcript) {
  const action = studyAction(preview?.action);
  if (!action || !studyId(preview?.id) || !Number.isSafeInteger(preview.expiresAt)) return null;
  const label = action.kind === 'open' ? `Open ${action.view}` : action.kind === 'capture' ? 'Save a note in Write' : action.kind === 'task' ? 'Create a task in Study'
    : `${{ start: 'Start', pause: 'Pause', resume: 'Resume' }[action.operation]} Focus`;
  const details = [];
  let confirmable = true;
  if (transcript) {
    if (echoSafe(transcript, secrets)) details.push(`Transcript: ${escaped(transcript)}`);
    else confirmable = false;
  }
  if (action.kind === 'capture' || action.kind === 'task') {
    const fields = [['Title', action.title], ['Course', action.course], ...(action.kind === 'capture' ? [['Note', preview.note]] : [])];
    for (const [field, value] of fields) {
      if (field === 'Course' && value === undefined) continue;
      if (!echoSafe(value, secrets) || !normalized(text).includes(normalized(value))) {
        confirmable = false;
      } else {
        details.push(`${field}: ${escaped(value)}`);
      }
    }
    if (action.task) details.push('Create a linked Study assignment.');
  }
  if (action.minutes) details.push(`Focus timer: ${action.minutes} minutes. An existing timer will not be reset.`);
  const heading = `Study Bridge preview: ${label}`;
  if (heading.length + details.join('\n').length > 1750) {
    confirmable = false;
    details.length = 0;
  }
  return {
    confirmable,
    text: [heading, ...details, '', confirmable
      ? 'Reply to this message with `!confirm`, `!edit <new request>`, or `!cancel`.'
      : 'Review and approve the full preview on the PC, or reply here with `!cancel`.'].join('\n'),
  };
}

function spokenStudyText(transcript) {
  // Recover a clipped start word or a misheard article, not the duration or
  // action. The strict study parser still validates the full timer phrase.
  const timer = /^(?:start out|star(?: a)?) (.{1,32}?[\s\p{Dash_Punctuation}]+minutes? focus timer[.!?]*)$/iu.exec(transcript);
  if (timer) return `Start a ${timer[1]}`;
  // Whisper may omit the separator. Restore it only for these explicit
  // capture/task forms; the original transcript is still shown for review.
  const parts = /^((?:(?:save(?: this as)?|capture)\s+(?:[\p{L}\d -]{1,80}?\s+)?note(?:\s+as\s+a\s+task)?|(?:create|add)\s+(?:[\p{L}\d -]{1,80}?\s+)?task))(?:\s*:|\s+[—–-]\s+|[,.]\s+|\s+colon\b|\s+)\s*([\s\S]+)$/iu.exec(transcript);
  if (!parts) return transcript;
  const body = parts[2].replace(/(?<![.!?])\s+(make it a task(?: and start a [\w -]+ minutes? focus (?:session|timer))?[.!?]*)$/i, '. $1');
  return `${parts[1]}: ${body}`;
}

export function createStudyDiscord({
  createClient = makeClient, dispatch, available, onDisconnect = () => {}, redact = () => [], now = Date.now,
  fetchImpl, transcribe, voiceAvailable = () => typeof transcribe === 'function', companionAsk: initialAsk,
}) {
  let companionAsk = initialAsk;
  let active;
  const current = run => active === run;
  const ready = (run, generation) => current(run) && run.state === 'ready' && run.generation === generation && available();
  const source = run => `discord:${run.owner.userId}`;

  function invalidate(run, notify) {
    run.generation++;
    run.cutoff = Math.max(run.cutoff, now());
    run.voiceWork?.abort();
    run.invite = run.pending = run.preview = run.undo = null;
    if (notify && run.owner) onDisconnect(source(run));
  }
  function expire(run) {
    const time = now();
    for (const key of ['invite', 'pending', 'preview', 'undo']) {
      if (run[key]?.expiresAt <= time) run[key] = null;
    }
  }
  async function send(run, generation, channel, content, extra) {
    if (!ready(run, generation)) return null;
    const sent = await boundedDiscordCall(async () => {
      try {
        return await channel.send({
          content, ...extra, allowedMentions: { parse: [], repliedUser: false }, flags: SUPPRESS_EMBEDS,
        });
      } catch (error) {
        if (error?.status === 429 || Number(error?.retryAfter) > 0) {
          const wait = Number(error.retryAfter);
          run.companionPauseUntil = now() + (Number.isFinite(wait) && wait > 0 ? wait * 1000 : 60_000);
        }
        throw error;
      }
    });
    return ready(run, generation) && id(sent?.id) ? sent.id : null;
  }
  async function answerPet(run, message) {
    if (!run.messagingAi) return scriptedReply(message);
    if (safetyMatch(message)) return 'You deserve support from a person right now. Tele-MANAS 14416. Emergency 112.';
    const turns = (run.companionTurns || []).slice(-4);
    const payload = messagingPayload({ message, turns, profile: run.companionProfile || {}, memories: [] });
    run.lastMessaging = payload;
    let modelText = '';
    try {
      const answered = typeof companionAsk === 'function' ? await companionAsk(payload) : '';
      modelText = typeof answered === 'string' ? answered : '';
    } catch { modelText = ''; }
    const reply = companionAiReply({ message, ai: true, modelText });
    run.companionTurns = [...turns, { role: 'user', content: String(message).slice(0, 240) }, { role: 'assistant', content: reply.text }].slice(-4);
    return `AI reply\n${reply.text}`;
  }
  async function showPreview(run, generation, channel, preview, text, transcript) {
    const formatted = formatPreview(preview, text, [run.token, ...redact()].filter(Boolean), transcript);
    if (!formatted || preview.expiresAt <= now()) return;
    const binding = { id: preview.id, expiresAt: preview.expiresAt, confirmable: formatted.confirmable, voice: Boolean(transcript) };
    run.preview = binding;
    binding.messageId = await send(run, generation, channel, formatted.text);
  }
  async function showReceipt(run, generation, channel, result) {
    const text = receipt(result, 'Study Bridge action confirmed.');
    if (!studyId(result?.undoId)) {
      await send(run, generation, channel, text);
      return;
    }
    const binding = { id: result.undoId, expiresAt: now() + UNDO_MS };
    run.undo = binding;
    binding.messageId = await send(run, generation, channel, `${text} Reply to this message with \`!undo\` to remove the unchanged ${text === 'Study task saved.' ? 'task' : 'capture'}.`);
  }
  async function hear(run, generation, event) {
    const work = new AbortController();
    run.voiceWork = work;
    const signal = AbortSignal.any([work.signal, AbortSignal.timeout(VOICE_TIMEOUT)]);
    try {
      const buffer = await downloadDiscordVoice(event.attachment, { fetchImpl, signal });
      if (!ready(run, generation) || signal.aborted) return '';
      // Race the overall deadline even if an injected decoder does not honor it.
      let abort;
      try {
        const stopped = new Promise(resolve => {
          abort = () => resolve('');
          if (signal.aborted) abort();
          else signal.addEventListener('abort', abort, { once: true });
        });
        const text = await Promise.race([transcribe(buffer, { signal }), stopped]);
        return ready(run, generation) && !signal.aborted && typeof text === 'string' ? text.trim() : '';
      } finally { signal.removeEventListener('abort', abort); }
    } catch { return ''; }
    finally { if (run.voiceWork === work) run.voiceWork = null; }
  }
  async function handle(run, generation, event) {
    if (!ready(run, generation) || event.time <= run.cutoff || now() - event.time > FRESH_MS) return;
    expire(run);
    const { text, peer, replyTo } = event;
    let channel = event.channel;
    if (event.resolveChannel) {
      channel = await boundedDiscordCall(() => event.resolveChannel(peer.channelId));
      if (!ready(run, generation) || !directChannel(channel, peer) || now() - event.time > FRESH_MS) return;
      expire(run);
    }
    if (!run.owner) {
      const { invite } = run;
      const code = pairCode(text);
      if (!invite || run.approving || !code || !timingSafeEqual(Buffer.from(code), Buffer.from(invite.code))) return;
      run.invite = null;
      run.pending = { ...peer, id: newCode(), expiresAt: invite.expiresAt };
      await send(run, generation, channel, 'Pairing requested. Approve this Discord account on the StillVoice PC.');
      return;
    }
    if (peer.channelId !== run.owner.channelId || peer.userId !== run.owner.userId) return;
    if (/^!pair\b/i.test(text)) return;
    const secrets = [run.token, ...redact()].filter(Boolean);
    if (secrets.some(secret => text.includes(secret))) return;
    run.channel = channel;

    let request;
    let context;
    let transcript;
    if (event.voice) {
      if (!event.attachment) {
        await send(run, generation, channel, 'Send one Discord voice note (15 seconds or shorter, up to 512 KiB), or use keyboard dictation.');
        return;
      }
      if (typeof transcribe !== 'function' || !voiceAvailable()) {
        await send(run, generation, channel, 'Voice transcription is not ready. Set up local FFmpeg and Whisper in StillVoice → Connect, or use keyboard dictation.');
        return;
      }
      if (run.preview) {
        await send(run, generation, channel, 'Confirm, edit, or cancel the current preview first.');
        return;
      }
      transcript = await hear(run, generation, event);
      if (!ready(run, generation) || now() - event.time > FRESH_MS) return;
      if (!echoSafe(transcript, secrets) || transcript.length > MAX_STUDY_INSTRUCTION) {
        await send(run, generation, channel, 'I couldn’t use that voice note. Try a short study command or use keyboard dictation.');
        return;
      }
      if (voiceAddressed(transcript)) {
        await send(run, generation, channel, `Transcript: ${escaped(transcript)}\n\n${scriptedReply(transcript)}`);
        return;
      }
      if (/^(?:!|ask\s*:)/i.test(transcript)) {
        await send(run, generation, channel, 'I couldn’t use that voice note. Try a short study command or use keyboard dictation.');
        return;
      }
      context = { execution: 'voice', transcript };
      request = typedStudyRequest(spokenStudyText(transcript));
    } else if (/^!help$/i.test(text)) {
      await send(run, generation, channel, HELP + '\n' + COMPANION_HELP);
      return;
    } else if (/^!mode$/i.test(text)) {
      await send(run, generation, channel, run.mode === 'instant'
        ? 'Mode: Instant. Exact text requests apply immediately. Voice notes and `!review <request>` still show a preview.'
        : 'Mode: Review. Note, task, and timer requests show a preview before changes.');
      return;
    } else if (/^!review\b/i.test(text)) {
      const instruction = /^!review\s+([\s\S]+)$/i.exec(text)?.[1];
      if (!instruction) {
        await send(run, generation, channel, 'Send `!review <request>` to preview a text request.');
        return;
      }
      request = typedStudyRequest(instruction);
      context = { execution: 'review' };
    } else if (text.startsWith('!')) {
      const companion = companionChatCommand(text, {
        prefix: '!', at: now(), recent: run.companionRecent || [], pauseUntil: run.companionPauseUntil || 0,
      });
      if (companion?.handled && companion.op === 'low-stim') {
        run.companionRecent = companion.recent;
        request = { v: 1, type: 'propose', action: { kind: 'low-stim', on: true } };
      } else if (companion?.handled) {
        run.companionRecent = companion.recent;
        if (companion.nudges === true || companion.nudges === false) run.nudges = companion.nudges && !companion.night;
        const body = companion.kind === 'reply' ? await answerPet(run, companion.message) : companion.text;
        const extra = companion.card ? { files: [{ attachment: Buffer.from(COMPANION_PNG_BASE64, 'base64'), name: 'companion.png' }] } : undefined;
        await send(run, generation, channel, body, extra);
        return;
      }
      if (!request) {
        const command = /^!(edit|confirm|cancel|undo)(?:\s+([\s\S]+))?$/i.exec(text);
        const type = command?.[1].toLowerCase();
        const binding = type === 'undo' ? run.undo : run.preview;
        if (!command || !binding?.messageId || binding.messageId !== replyTo || (type === 'edit') !== Boolean(command[2])
          || type === 'confirm' && !binding.confirmable) {
          await send(run, generation, channel, 'Reply to the current Study Bridge preview or receipt with the command shown there.');
          return;
        }
        request = type === 'edit' ? typedStudyRequest(command[2], binding.id) : { v: 1, type, id: binding.id };
        if (type === 'edit') {
          if (binding.voice) transcript = command[2];
          context = binding.voice ? { execution: 'voice', transcript } : { execution: 'review' };
        }
      }
    } else {
      request = typedStudyRequest(text);
      if (run.mode === 'instant') context = { execution: 'instant' };
    }
    request = studyRequest(request);
    if (!request) {
      await send(run, generation, channel, 'That request is too long or invalid. Try a short study instruction.');
      return;
    }
    const result = await dispatch(source(run), request, context);
    if (!ready(run, generation)) return;
    if (!result?.ok) {
      const hint = {
        pending: 'Confirm, edit, or cancel the current preview first.',
        expired: 'This preview has changed or expired. Request a new preview.',
        unknown_request: transcript ? (request.type === 'replace'
          ? 'I couldn’t match that correction. Reply to the current preview with `!edit <request>` or `!cancel`.'
          : 'I couldn’t match that voice request. Correct it as text with `!review <request>` or try another recording.')
          : 'Try “Open Study” or “Save a Science note: …”, or send `!help` for examples.',
        changed: 'The timer or saved work has changed. Check StillVoice on the PC before trying again.',
        note_needed: 'Include a note or put it on a separate line beginning with “Note:” after an Ask request.',
        unavailable: 'Keep StillVoice awake and unlocked on the PC.',
      }[result?.error] || 'The request could not be completed. Check Study Bridge on the PC.';
      // Do not echo arbitrary renderer output.
      const original = echoSafe(transcript, secrets) && result?.error === 'unknown_request' && escaped(transcript).length <= 1500
        ? `Transcript: ${escaped(transcript)}\n\n` : '';
      await send(run, generation, channel, original + hint);
    } else if (result.preview) {
      await showPreview(run, generation, channel, result.preview, [request.text, request.note].filter(Boolean).join('\n'), transcript);
    } else if (request.type === 'confirm') {
      run.preview = null;
      await showReceipt(run, generation, channel, result);
    } else if (request.type === 'cancel') {
      run.preview = null;
      await send(run, generation, channel, 'Cancelled. Nothing was changed.');
    } else if (request.type === 'undo') {
      run.undo = null;
      await send(run, generation, channel, result.message === 'Study task undone. The timer was not changed.'
        ? result.message : 'Note and any linked assignment undone. The timer was not changed.');
    } else {
      if (result.undoId) await showReceipt(run, generation, channel, result);
      else await send(run, generation, channel, receipt(result, 'Study Bridge request completed.'));
    }
  }

  function queue(run, message, resolveChannel) {
    const generation = run.generation;
    if (!ready(run, generation) || run.waiting >= MAX_WAITING) return;
    const event = incoming(message, resolveChannel);
    const time = now();
    if (!event || event.time <= run.cutoff || event.time < time - FRESH_MS || event.time > time + 5000) return;
    if (run.owner && (run.owner.channelId !== event.peer.channelId || run.owner.userId !== event.peer.userId)) return;
    if (!run.owner) {
      const { invite } = run;
      const code = pairCode(event.text);
      if (!invite || invite.expiresAt <= time || !code || !timingSafeEqual(Buffer.from(code), Buffer.from(invite.code))) return;
    }
    for (const [key, expiresAt] of run.seen) if (expiresAt <= time) run.seen.delete(key);
    if (run.seen.has(event.id) || run.seen.size >= MAX_SEEN) return;
    run.seen.set(event.id, event.time + FRESH_MS);
    run.waiting++;
    run.queue = run.queue.then(() => handle(run, generation, event)).catch(() => {}).finally(() => { run.waiting--; });
  }

  async function connect(run) {
    try {
      const client = await createClient();
      if (!current(run)) { await closeClient(client); return; }
      run.client = client;
      const reached = () => {
        if (!current(run) || run.state === 'ready' || run.state === 'error' || !id(client.user?.id)) return;
        // Never act on events buffered before this connected session.
        invalidate(run, true);
        run.bot = { id: client.user.id, username: username(client.user.username) };
        run.state = 'ready';
        run.error = null;
      };
      const disconnected = () => {
        if (!current(run) || run.state === 'error') return;
        if (run.state === 'ready') invalidate(run, true);
        run.state = 'reconnecting';
      };
      const failed = () => {
        if (!current(run)) return;
        invalidate(run, true);
        run.state = 'error';
        run.error = 'Discord ended the bot session. Check the token and start the bot again.';
        void closeClient(client);
      };
      client.on('clientReady', reached);
      client.on('shardReady', reached);
      client.on('shardResume', reached);
      client.on('shardDisconnect', failed);
      client.on('shardReconnecting', disconnected);
      client.on('invalidated', failed);
      // SDK errors can include requests/credentials. Do not log or forward them.
      client.on('error', () => {});
      client.on('shardError', () => {});
      client.on('messageCreate', message => queue(run, message));
      client.on('raw', packet => {
        const data = packet?.d;
        // Discord makes channel_type optional. The SDK cannot construct an
        // uncached channel in that case, so verify it via REST before routing.
        if (packet?.t !== 'MESSAGE_CREATE' || !data || data.channel_type != null ||
          !id(data.channel_id) || data.guild_id != null || !client.channels?.fetch ||
          client.channels.cache?.has(data.channel_id)) return;
        const ref = data.message_reference;
        queue(run, {
          id: data.id, content: data.content, type: data.type, author: data.author,
          guildId: data.guild_id, channelId: data.channel_id, webhookId: data.webhook_id,
          flags: data.flags, attachments: data.attachments,
          messageSnapshots: { size: data.message_snapshots?.length ?? 0 },
          reference: ref && { channelId: ref.channel_id, guildId: ref.guild_id, messageId: ref.message_id, type: ref.type },
        }, channelId => client.channels.fetch(channelId));
      });
      await client.login(run.token);
    } catch {
      if (!current(run)) return;
      invalidate(run, true);
      run.state = 'error';
      run.error = 'Discord could not start the bot. Check the bot token and the PC internet connection.';
      await closeClient(run.client);
    }
  }
  return {
    start({ token, owner }) {
      if (active || !isDiscordStudyToken(token)) return false;
      const run = { token, owner: ownerOf(owner), mode: 'review', state: 'connecting', error: null, bot: null,
        generation: 0, cutoff: now(), queue: Promise.resolve(), waiting: 0, seen: new Map() };
      active = run;
      void connect(run);
      return true;
    },
    async stop() {
      const run = active;
      if (!run) return;
      active = null;
      invalidate(run, true);
      await closeClient(run.client);
    },
    revoke() {
      if (!active) return;
      invalidate(active, true);
      active.owner = active.channel = null;
      active.mode = 'review';
      active.nudges = false;
      active.companionTurns = [];
      active.companionRecent = [];
    },
    setMessaging(on) {
      if (active) active.messagingAi = on === true;
      return on === true;
    },
    setCompanionAsk(ask) { companionAsk = ask; },
    noteFocusEnded({ dnd = false } = {}) {
      const run = active;
      if (!run?.owner || !run.channel || !ready(run, run.generation)) return false;
      if (!nudgeAllowed({ enabled: run.nudges === true, sentToday: run.nudgeCount || 0, at: now(), dnd })) return false;
      run.nudgeCount = (run.nudgeCount || 0) + 1;
      void send(run, run.generation, run.channel, 'Focus ended. A calm breath is here if you want it.');
      return true;
    },
    setMode(mode) {
      const run = active;
      if (!run?.owner || !ready(run, run.generation) || !['review', 'instant'].includes(mode)) return false;
      if (run.mode !== mode) {
        invalidate(run, true);
        run.mode = mode;
      }
      return true;
    },
    invalidate() { if (active) invalidate(active, false); },
    invite() {
      const run = active;
      if (!run || !ready(run, run.generation) || run.owner || run.approving) return null;
      run.pending = null;
      run.invite = { code: newCode(), expiresAt: now() + INVITE_MS };
      return { ...run.invite };
    },
    async approve(requestId, persist) {
      const run = active;
      if (!run || !ready(run, run.generation) || run.owner || run.approving) return null;
      expire(run);
      const candidate = run.pending;
      if (!candidate || candidate.id !== requestId) return null;
      const owner = ownerOf(candidate);
      run.approving = true;
      run.pending = null;
      try {
        await persist(owner);
        if (!current(run)) return null;
        invalidate(run, false);
        run.owner = owner;
        return owner;
      } finally { run.approving = false; }
    },
    async publish(remote, id, result) {
      const run = active;
      if (!run?.owner || !run.channel || remote !== source(run) || !result?.ok || !ready(run, run.generation)) return false;
      expire(run);
      const generation = run.generation;
      if (run.undo?.id === id) {
        run.undo = null;
        await send(run, generation, run.channel, 'The capture was undone on the PC. The timer was not changed.');
        return true;
      }
      if (run.preview?.id !== id) return false;
      run.preview = null;
      if (result.preview && studyId(result.preview.id)) {
        run.preview = { id: result.preview.id, expiresAt: result.preview.expiresAt };
        await send(run, generation, run.channel, 'The PC updated the preview. Review and approve it on the PC.');
      } else {
        await showReceipt(run, generation, run.channel, { ...result, message: receipt(result, 'The PC resolved the preview.') });
      }
      return true;
    },
    status() {
      const run = active;
      if (run) expire(run);
      const owner = run?.owner ? { userId: run.owner.userId, username: run.owner.username } : null;
      const pending = run?.pending;
      return { state: run?.state ?? 'stopped', mode: run?.mode ?? 'review', messaging: run?.messagingAi === true, error: run?.error ?? null, bot: run?.bot ?? null, owner,
        inviteExpiresAt: run?.invite?.expiresAt ?? null,
        pending: pending ? { id: pending.id, userId: pending.userId, username: pending.username, expiresAt: pending.expiresAt } : null };
    },
  };
}
