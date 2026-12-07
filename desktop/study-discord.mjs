import { randomBytes, timingSafeEqual } from 'node:crypto';
import { MAX_STUDY_INSTRUCTION, studyAction, studyId, studyRequest } from '../server/study-wire.mjs';
import { studyReceiptMessages, typedStudyRequest } from './study-message.mjs';

const DISCORD_EPOCH = 1420070400000n;
const FRESH_MS = 60_000;
const INVITE_MS = 5 * 60_000;
const UNDO_MS = 5 * 60_000;
const MAX_SEEN = 512;
const MAX_WAITING = 12;
const SEND_TIMEOUT = 10_000;
const DM = 1;
const REPLY = 19;
const SUPPRESS_EMBEDS = 4;
const newCode = () => randomBytes(12).toString('base64url');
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
  if (!text) return null;
  const replyTo = type === REPLY && reference?.channelId === channelId && !reference.guildId && id(reference.messageId)
    ? reference.messageId : null;
  return {
    id: message.id, time: Number((BigInt(message.id) >> 22n) + DISCORD_EPOCH),
    peer, text, replyTo, channel, resolveChannel,
  };
}

const normalized = text => text.replace(/\s+/g, ' ').trim();
const escaped = text => text.replace(/[\\`*_~|<>\[\]#]/g, '\\$&')
  .replace(/(^|\n)([+-]|\d+\.)(?= )/g, '$1\\$2');

function formatPreview(preview, text, secrets) {
  const action = studyAction(preview?.action);
  if (!action || !studyId(preview?.id) || !Number.isSafeInteger(preview.expiresAt)) return null;
  const label = action.kind === 'open' ? `Open ${action.view}` : action.kind === 'capture' ? 'Save a note in Write'
    : `${{ start: 'Start', pause: 'Pause', resume: 'Resume' }[action.operation]} Focus`;
  const details = [];
  let confirmable = true;
  if (action.kind === 'capture') {
    for (const [field, value] of [['Title', action.title], ['Course', action.course], ['Note', preview.note]]) {
      if (field !== 'Note' && value === undefined) continue;
      if (!value || /[\p{Cf}\p{Cs}]/u.test(value) || /[\x00-\x08\x0b-\x1f\x7f]/.test(value)
        || secrets.some(secret => value.includes(secret)) || !normalized(text).includes(normalized(value))) {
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

export function createStudyDiscord({
  createClient = makeClient, dispatch, available, onDisconnect = () => {}, redact = () => [], now = Date.now,
}) {
  let active;
  const current = run => active === run;
  const ready = (run, generation) => current(run) && run.state === 'ready' && run.generation === generation && available();
  const source = run => `discord:${run.owner.userId}`;

  function invalidate(run, notify) {
    run.generation++;
    run.cutoff = Math.max(run.cutoff, now());
    run.invite = run.pending = run.preview = run.undo = null;
    if (notify && run.owner) onDisconnect(source(run));
  }
  function expire(run) {
    const time = now();
    for (const key of ['invite', 'pending', 'preview', 'undo']) {
      if (run[key]?.expiresAt <= time) run[key] = null;
    }
  }
  async function send(run, generation, channel, content) {
    if (!ready(run, generation)) return null;
    const sent = await boundedDiscordCall(() => channel.send({
      content, allowedMentions: { parse: [], repliedUser: false }, flags: SUPPRESS_EMBEDS,
    }));
    return ready(run, generation) && id(sent?.id) ? sent.id : null;
  }
  async function showPreview(run, generation, channel, preview, text) {
    const formatted = formatPreview(preview, text, [run.token, ...redact()].filter(Boolean));
    if (!formatted || preview.expiresAt <= now()) return;
    const binding = { id: preview.id, expiresAt: preview.expiresAt, confirmable: formatted.confirmable };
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
    binding.messageId = await send(run, generation, channel, `${text} Reply to this message with \`!undo\` to remove the unchanged capture.`);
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
      const code = /^!pair ([\w-]{16})$/.exec(text)?.[1];
      if (!invite || run.approving || !code || !timingSafeEqual(Buffer.from(code), Buffer.from(invite.code))) return;
      run.invite = null;
      run.pending = { ...peer, id: newCode(), expiresAt: invite.expiresAt };
      await send(run, generation, channel, 'Pairing requested. Approve this Discord account on the StillVoice PC.');
      return;
    }
    if (peer.channelId !== run.owner.channelId || peer.userId !== run.owner.userId) return;
    if (text.startsWith('!pair')) return;
    if ([run.token, ...redact()].some(secret => secret && text.includes(secret))) return;
    run.channel = channel;

    let request;
    if (text.startsWith('!')) {
      const command = /^!(edit|confirm|cancel|undo)(?:\s+([\s\S]+))?$/i.exec(text);
      const type = command?.[1].toLowerCase();
      const binding = type === 'undo' ? run.undo : run.preview;
      if (!command || !binding?.messageId || binding.messageId !== replyTo || (type === 'edit') !== Boolean(command[2])
        || type === 'confirm' && !binding.confirmable) {
        await send(run, generation, channel, 'Reply to the current Study Bridge preview or receipt with the command shown there.');
        return;
      }
      request = type === 'edit' ? typedStudyRequest(command[2], binding.id) : { v: 1, type, id: binding.id };
    } else {
      request = typedStudyRequest(text);
    }
    request = studyRequest(request);
    if (!request) {
      await send(run, generation, channel, 'That request is too long or invalid. Try a short study instruction.');
      return;
    }
    const result = await dispatch(source(run), request);
    if (!ready(run, generation)) return;
    if (!result?.ok) {
      const hint = {
        pending: 'Confirm, edit, or cancel the current preview first.',
        expired: 'This preview has changed or expired. Request a new preview.',
        unknown_request: 'Try “Open Study” or “Save a Science note: …”. You can also use the example in StillVoice → Connect.',
        note_needed: 'Include a note or put it on a separate line beginning with “Note:” after an Ask request.',
        unavailable: 'Keep StillVoice awake and unlocked on the PC.',
      }[result?.error] || 'The request could not be completed. Check Study Bridge on the PC.';
      // Do not echo arbitrary renderer output.
      await send(run, generation, channel, hint);
    } else if (result.preview) {
      await showPreview(run, generation, channel, result.preview, [request.text, request.note].filter(Boolean).join('\n'));
    } else if (request.type === 'confirm') {
      run.preview = null;
      await showReceipt(run, generation, channel, result);
    } else if (request.type === 'cancel') {
      run.preview = null;
      await send(run, generation, channel, 'Cancelled. Nothing was changed.');
    } else if (request.type === 'undo') {
      run.undo = null;
      await send(run, generation, channel, 'Note and any linked assignment undone. The timer was not changed.');
    } else {
      await send(run, generation, channel, receipt(result, 'Study Bridge request completed.'));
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
      const code = /^!pair ([\w-]{16})$/.exec(event.text)?.[1];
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
      const run = { token, owner: ownerOf(owner), state: 'connecting', error: null, bot: null,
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
      return { state: run?.state ?? 'stopped', error: run?.error ?? null, bot: run?.bot ?? null, owner,
        inviteExpiresAt: run?.invite?.expiresAt ?? null,
        pending: pending ? { id: pending.id, userId: pending.userId, username: pending.username, expiresAt: pending.expiresAt } : null };
    },
  };
}
