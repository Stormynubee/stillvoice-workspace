import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createStudyDiscord } from '../desktop/study-discord.mjs';
import { createStudyBridgeHost } from '../desktop/study-bridge-host.mjs';
import { createStudyBridge } from '../src/core/study-bridge.mjs';
import { createInitialState } from '../src/core/workspace.mjs';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz.testDE.abcdefghijklmnopqrstuvwxyz';
const KEY = 'local-test-key';
const USER = '245690395820195892';
const STRANGER = '245690395820195893';
const BOT = '245690395820195894';
const CHANNEL = '245690395820195895';
const SECOND_CHANNEL = '245690395820195896';
const AUDIO = '245690395820195897';
const OWNER = { userId: USER, channelId: CHANNEL, username: 'student' };
const DEMO = 'Save this as a Science note: Compare shade and sunlight. Make it a task and start a ten-minute focus session.';
const VOICE_NOTE = { flags: 8192, attachments: [
  { id: AUDIO, content_type: 'audio/ogg', size: 3, duration_secs: 1, url: `https://cdn.discordapp.com/attachments/${CHANNEL}/${AUDIO}/voice-message.ogg?ex=0&is=0&hm=0` },
] };

function fakeDiscord({ now = Date.now, failLogin = false } = {}) {
  let counter = 0n;
  const snowflake = time => (((BigInt(time) - 1420070400000n) << 22n) + ++counter).toString();
  const client = new EventEmitter();
  const messages = [];
  let failSend = false;
  let closed = false;
  client.login = async token => {
    assert.equal(token, TOKEN);
    if (failLogin) throw Error(`Login failed: ${token}`);
    client.user = { id: BOT, username: 'stillvoice_test' };
    client.emit('clientReady');
  };
  client.destroy = async () => { closed = true; };
  return {
    client, messages,
    isClosed: () => closed,
    setSendFailure: value => { failSend = value; },
    event(text, { reply, user = USER, channelId = CHANNEL, at = now(), ...overrides } = {}) {
      return {
        id: snowflake(at), content: text, type: reply ? 19 : 0, channelId, guildId: null,
        author: { id: user, username: 'student', bot: false },
        channel: { id: channelId, type: 1, recipientId: user, async send(payload) {
          if (failSend) throw Error('Delivery failed');
          const id = snowflake(now());
          messages.push({ ...payload, id, channelId });
          return { id };
        } },
        ...(reply ? { reference: { channelId, messageId: reply } } : {}),
        ...overrides,
      };
    },
  };
}

async function fixture(t, { owner = OWNER, activeTimer = false, ...options } = {}) {
  let time = Date.UTC(2026, 11, 7);
  let unlocked = true;
  const fake = fakeDiscord({ now: () => time });
  const changes = [];
  const calls = [];
  const views = [];
  const initial = createInitialState();
  if (activeTimer) initial.focus = { ...initial.focus, status: 'running', deadline: time + 120_000 };
  let state = initial;
  const bridge = createStudyBridge({
    now: () => time, state: () => state, save: next => { changes.push(next); state = next; }, open: view => views.push(view),
  });
  const service = createStudyDiscord({
    createClient: async () => fake.client, available: () => unlocked, now: () => time,
    redact: () => [KEY], onDisconnect: bridge.clear,
    dispatch: async (source, req, context) => { calls.push({ source, req, context }); return bridge.dispatch(source, req, context); },
    ...options,
  });
  t.after(() => service.stop());
  assert.equal(service.start({ token: TOKEN, owner }), true);
  await setImmediate();
  assert.equal(service.status().state, 'ready');
  async function send(text, options) {
    time++;
    const message = fake.event(text, options);
    fake.client.emit('messageCreate', message);
    await setImmediate();
    return message;
  }
  return {
    ...fake, bridge, service, calls, changes, initial, send, views,
    last: () => fake.messages.at(-1), advance: ms => { time += ms; },
    lock() { unlocked = false; service.invalidate(); bridge.setAvailable(false); },
    unlock() { unlocked = true; service.invalidate(); bridge.setAvailable(true); },
    get state() { return state; },
  };
}

test('requires a one-use invite and exact desktop approval before accepting a specific DM and user', async t => {
  const f = await fixture(t, { owner: null });
  const { code } = f.service.invite();
  const wrongCode = code[0] === code[0].toLowerCase() ? code[0].toUpperCase() : code[0].toLowerCase();
  await f.send(`!PAIR ${(wrongCode === code[0] ? 'Z' : wrongCode) + code.slice(1)}`);
  assert.equal(f.service.setMode('instant'), false);
  await f.send(DEMO);
  await f.send(`!pair ${code}`, { guildId: SECOND_CHANNEL });
  await f.send(`!pair ${code}`, { messageSnapshots: new Map([[0, {}]]) });
  assert.equal(f.service.status().pending, null);
  await f.send(`!PaIr ${code}`);
  const pending = f.service.status().pending;
  assert.equal(pending.userId, USER);
  await f.send(`!pair ${code}`, { channelId: SECOND_CHANNEL, user: STRANGER });
  assert.equal(f.service.status().pending.id, pending.id);
  await f.send(DEMO);
  assert.equal(f.calls.length, 0);
  assert.equal(await f.service.approve('not-the-candidate', assert.fail), null);
  await assert.rejects(f.service.approve(pending.id, async () => { throw Error('cannot save'); }), /cannot save/);
  assert.equal(f.service.status().owner, null);
  const second = f.service.invite();
  await f.send(`!pair ${second.code}`);
  const candidate = f.service.status().pending;
  assert.deepEqual(await f.service.approve(candidate.id, async owner => assert.deepEqual(owner, OWNER)), OWNER);
  await f.send(DEMO, { channelId: SECOND_CHANNEL });
  await f.send(DEMO, { user: STRANGER });
  await f.send(DEMO, { webhookId: BOT });
  await f.send(DEMO, { author: { id: BOT, bot: true } });
  await f.send(DEMO, { reference: { type: 1 } });
  await f.send(DEMO, { channel: { type: 3, id: CHANNEL } });
  assert.equal(f.calls.length, 0);
  await f.send(DEMO);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].source, `discord:${USER}`);
  assert.match(f.last().content, /10 minutes/);
});

test('a Discord DM can edit, confirm once, and undo only by replying to the matching output', async t => {
  const f = await fixture(t, { activeTimer: true });
  await f.send(DEMO);
  const first = f.last();
  assert.match(first.content, /Note: Compare shade and sunlight/);
  assert.deepEqual(first.allowedMentions, { parse: [], repliedUser: false });
  assert.deepEqual(f.changes, []);
  await f.send('!EdIt Save a Science note: Record clouds. Make it a task.', { reply: first.id });
  const updated = f.last();
  await f.send('!confirm', { reply: first.id });
  await f.send('!confirm', { reply: updated.id, reference: { channelId: SECOND_CHANNEL, messageId: updated.id } });
  await f.send('!confirm');
  assert.deepEqual(f.changes, []);
  const confirm = await f.send('!CONFIRM', { reply: updated.id });
  const saved = f.last();
  f.client.emit('messageCreate', confirm);
  await setImmediate();
  assert.equal(f.changes.length, 1);
  assert.equal(f.state.drafts.at(-1).body, 'Record clouds.');
  assert.equal(f.state.tasks.at(-1).draftId, f.state.drafts.at(-1).id);
  assert.equal(f.state.focus, f.initial.focus);
  await f.send('!undo', { reply: updated.id });
  assert.equal(f.changes.length, 1);
  await f.send('!UNDO', { reply: saved.id });
  assert.equal(f.changes.length, 2);
  assert.deepEqual(f.state.tasks, f.initial.tasks);
  assert.deepEqual(f.state.drafts, f.initial.drafts);
  assert.equal(f.state.focus, f.initial.focus);
});

test('PC edits invalidate old Discord confirmation without echoing PC-only text', async t => {
  const f = await fixture(t);
  await f.send(DEMO);
  const reply = f.last().id;
  const { preview } = f.bridge.view();
  const replacement = await f.bridge.dispatch('pc', {
    v: 1, type: 'replace', id: preview.id, action: { ...preview.action, title: 'Private local title' }, note: 'Private local note',
  });
  assert.equal(await f.service.publish(`discord:${STRANGER}`, preview.id, replacement), false);
  assert.equal(await f.service.publish(`discord:${USER}`, preview.id, replacement), true);
  assert.match(f.last().content, /Review and approve it on the PC/);
  await f.send('!confirm', { reply });
  assert.equal(f.changes.length, 0);
  const confirmation = await f.bridge.dispatch('pc', { v: 1, type: 'confirm', id: replacement.preview.id });
  assert.equal(await f.service.publish(`discord:${USER}`, replacement.preview.id, confirmation), true);
  assert.equal(f.state.drafts.at(-1).body, 'Private local note');
  assert.equal(f.messages.some(msg => msg.content.includes('Private local')), false);
  assert.match(f.last().content, /Focus started/);
});

test('lock, disconnect, freshness, and revoke block stale or retransmitted commands', async t => {
  const f = await fixture(t);
  await f.send(DEMO);
  const beforeLock = f.last().id;
  f.lock();
  await f.send('!confirm', { reply: beforeLock });
  const queued = await f.send(DEMO);
  f.unlock();
  f.client.emit('messageCreate', queued);
  await f.send('!confirm', { reply: beforeLock });
  assert.equal(f.changes.length, 0);
  await f.send(DEMO);
  const beforeDisconnect = f.last().id;
  f.client.emit('shardReconnecting');
  assert.equal(f.service.status().state, 'reconnecting');
  f.client.emit('shardResume');
  assert.equal(f.service.status().state, 'ready');
  await f.send('!confirm', { reply: beforeDisconnect });
  assert.equal(f.changes.length, 0);
  await f.send(DEMO);
  const beforeRevoke = f.last().id;
  f.service.revoke();
  await f.send('!confirm', { reply: beforeRevoke });
  assert.equal(f.changes.length, 0);
  assert.equal(f.bridge.view().preview, null);
});

test('receipt delivery failure cannot replay a committed change', async t => {
  const f = await fixture(t);
  await f.send(DEMO);
  const reply = f.last().id;
  f.setSendFailure(true);
  const confirm = await f.send('!confirm', { reply });
  f.setSendFailure(false);
  f.client.emit('messageCreate', confirm);
  await f.send('!confirm', { reply });
  assert.equal(f.calls.filter(call => call.req.type === 'confirm').length, 1);
  assert.equal(f.state.tasks.length, f.initial.tasks.length + 1);
  assert.equal(f.state.focus.durationMs, 600_000);
});

test('PC mode switch fences old DMs, exact Instant tasks are undoable, and !review overrides Instant', async t => {
  const f = await fixture(t);
  const task = 'Create a Science task: Review DNA';
  await f.send('!HeLp');
  assert.match(f.last().content, /Create a Science task/);
  await f.send('!MODE');
  assert.match(f.last().content, /Mode: Review/);
  await f.send(task);
  assert.match(f.last().content, /Create a task in Study/);
  assert.equal(f.changes.length, 0);
  const old = f.last();
  f.advance(1);
  f.client.emit('messageCreate', f.event(task));
  assert.equal(f.service.setMode('instant'), true);
  await f.send('!CONFIRM', { reply: old.id });
  assert.equal(f.changes.length, 0);
  await f.send('!mode');
  assert.match(f.last().content, /Mode: Instant/);
  await f.send(task, { user: STRANGER });
  assert.equal(f.changes.length, 0);
  await f.send('!rEvIeW Open Focus');
  assert.deepEqual(f.views, []);
  await f.send('!CANCEL', { reply: f.last().id });
  const applied = await f.send(task);
  assert.match(f.last().content, /Study task saved.*!undo/);
  assert.equal(f.changes.length, 1);
  assert.deepEqual(f.state.drafts, f.initial.drafts);
  assert.equal(f.state.tasks.at(-1).title, 'Review DNA');
  const receipt = f.last();
  f.client.emit('messageCreate', applied);
  await f.send('!UNDO', { reply: receipt.id });
  assert.equal(f.changes.length, 2);
  assert.deepEqual(f.state, f.initial);
  f.setSendFailure(true);
  const noReceipt = await f.send(task);
  f.setSendFailure(false);
  f.client.emit('messageCreate', noReceipt);
  await f.send('!mode');
  assert.equal(f.changes.length, 3);
  f.service.revoke();
  assert.equal(f.service.status().mode, 'review');
  assert.equal(f.service.setMode('instant'), false);
});

test('native Discord voice is downloaded once and always needs a bound review, even in Instant', async t => {
  let downloads = 0;
  const f = await fixture(t, {
    fetchImpl: async () => { downloads++; return new Response(new Uint8Array([1, 2, 3])); },
    transcribe: async buffer => { assert.deepEqual([...buffer], [1, 2, 3]); return 'Open Focus.'; },
  });
  assert.equal(f.service.setMode('instant'), true);
  await f.send('', { ...VOICE_NOTE, user: STRANGER });
  await f.send('', { ...VOICE_NOTE, flags: 0 });
  await f.send('', { ...VOICE_NOTE, attachments: [{ ...VOICE_NOTE.attachments[0], duration_secs: 16 }] });
  assert.equal(downloads, 0);
  const message = await f.send('', {
    flags: { bitfield: 8192 }, attachments: new Map([[AUDIO, VOICE_NOTE.attachments[0]]]),
  });
  const preview = f.last();
  assert.match(preview.content, /Transcript: Open Focus\./);
  assert.deepEqual(f.views, []);
  assert.equal(f.bridge.view().preview.transcript, 'Open Focus.');
  f.client.channels = { cache: new Map(), fetch: async () => message.channel };
  f.client.emit('raw', { t: 'MESSAGE_CREATE', d: {
    ...VOICE_NOTE, id: message.id, author: message.author, channel_id: CHANNEL, content: '', type: 0,
  } });
  await f.send('!confirm');
  assert.deepEqual(f.views, []);
  await f.send('!confirm', { reply: preview.id });
  assert.deepEqual(f.views, ['focus']);
  assert.equal(downloads, 1);

  f.advance(1);
  f.client.emit('raw', { t: 'MESSAGE_CREATE', d: {
    ...VOICE_NOTE, id: f.event('').id, author: message.author, channel_id: CHANNEL, content: '', type: 0,
  } });
  await setImmediate();
  assert.match(f.last().content, /Transcript: Open Focus\./);
  assert.equal(downloads, 2);
  assert.deepEqual(f.views, ['focus']);
});

test('lock aborts a pending native Discord transcript before it reaches the Study router', async t => {
  let signal;
  let finish;
  const f = await fixture(t, {
    fetchImpl: async () => new Response(new Uint8Array([1, 2, 3])),
    transcribe: (_buffer, options) => {
      signal = options.signal;
      return new Promise(resolve => { finish = resolve; });
    },
  });
  await f.send('', VOICE_NOTE);
  assert.ok(signal);
  f.lock();
  assert.equal(signal.aborted, true);
  f.unlock();
  finish('Create a Science task: Review DNA');
  await f.send('!mode');
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.changes, []);
});

test('voice review shows the original transcript and interprets spoken punctuation without Instant writes', async t => {
  const transcript = 'Save a Science note as a task, Compare UV.';
  const f = await fixture(t, {
    fetchImpl: async () => new Response(new Uint8Array([1, 2, 3])),
    transcribe: async () => transcript,
  });
  assert.equal(f.service.setMode('instant'), true);
  await f.send('', VOICE_NOTE);
  assert.equal(f.changes.length, 0);
  assert.equal(f.bridge.view().preview.transcript, transcript);
  assert.match(f.last().content, /Create a linked Study assignment/);
  assert.match(f.last().content, /Note: Compare UV\./);
  await f.send('!EDIT Save a Science note as a task: Compare UV and shade.', { reply: f.last().id });
  assert.equal(f.changes.length, 0);
  await f.send('!CONFIRM', { reply: f.last().id });
  assert.equal(f.changes.length, 1);
  assert.equal(f.state.drafts.at(-1).body, 'Compare UV and shade.');
  assert.equal(f.state.tasks.at(-1).draftId, f.state.drafts.at(-1).id);
});

test('voice can recover a misheard timer opening without guessing the duration or executing it', async t => {
  let transcript = 'Star 10 winner to focus timer.';
  const f = await fixture(t, {
    fetchImpl: async () => new Response(new Uint8Array([1, 2, 3])),
    transcribe: async () => transcript,
  });
  assert.equal(f.service.setMode('instant'), true);
  await f.send('', VOICE_NOTE);
  assert.match(f.last().content, /couldn’t match/);
  assert.equal(f.bridge.view().preview, null);
  transcript = 'Start out ten minute focus timer.';
  await f.send('', VOICE_NOTE);
  assert.match(f.last().content, /Transcript: Start out ten minute focus timer\./);
  assert.match(f.last().content, /10 minutes/);
  assert.equal(f.state.focus.status, 'idle');
  await f.send('!CONFIRM', { reply: f.last().id });
  assert.equal(f.state.focus.durationMs, 600_000);
  assert.equal(f.state.focus.status, 'running');
});

test('an uncached event without a channel type must be verified as a one-to-one DM', async t => {
  const f = await fixture(t);
  const found = [];
  let channelType = 3;
  f.client.channels = {
    cache: new Map(),
    async fetch(channelId) {
      found.push(channelId);
      return { ...f.event('').channel, id: channelId, type: channelType };
    },
  };
  async function emit(content, { user = USER, reply } = {}) {
    f.advance(1);
    f.client.emit('raw', { t: 'MESSAGE_CREATE', d: {
      id: f.event('').id, content, type: reply ? 19 : 0, author: { id: user, username: 'student' },
      channel_id: CHANNEL, ...(reply ? { message_reference: { channel_id: CHANNEL, message_id: reply } } : {}),
    } });
    await setImmediate();
  }
  await emit(DEMO, { user: STRANGER });
  assert.deepEqual(found, []);
  await emit(DEMO);
  assert.deepEqual(f.calls, []);
  channelType = 1;
  await emit(DEMO);
  assert.match(f.last().content, /Study Bridge preview/);
  await emit('!confirm', { reply: f.last().id });
  assert.equal(f.state.focus.durationMs, 600_000);
  assert.deepEqual(found, [CHANNEL, CHANNEL, CHANNEL]);
});

test('token and login errors stay out of Discord output and status', async t => {
  const f = await fixture(t);
  await f.send(`Save a note: ${KEY}`);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.messages, []);
  const disconnected = fakeDiscord({ failLogin: true });
  const service = createStudyDiscord({ createClient: async () => disconnected.client, available: () => true, dispatch: assert.fail });
  t.after(() => service.stop());
  service.start({ token: TOKEN, owner: OWNER });
  await setImmediate();
  assert.equal(service.status().state, 'error');
  assert.equal(JSON.stringify(service.status()).includes(TOKEN), false);
  assert.equal(disconnected.isClosed(), true);
});

test('bot token is encrypted, status never exposes it, and stopping clears persisted approval', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-discord-settings-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const fake = fakeDiscord();
  // Fake safeStorage distinguishes ciphertext from plaintext without needing OS state.
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'kwallet',
    encryptString: text => Buffer.from([...text].reverse().join('')),
    decryptString: bytes => [...bytes.toString()].reverse().join(''),
  };
  const host = await createStudyBridgeHost({
    directory, safeStorage, speech: { available: () => false }, available: () => true,
    send: () => true, selectDecoder: async () => null, createDiscordClient: async () => fake.client,
  });
  try {
    const persisted = async () => JSON.parse(await readFile(join(directory, 'study-bridge.json'), 'utf8'));
    assert.equal(host.configure('status').discord.configured, false);
    assert.equal((await host.configure('discord:token', TOKEN)).ok, true);
    await setImmediate();
    assert.equal(host.configure('status').discord.state, 'ready');
    assert.equal((await host.configure('discord:mode', 'instant')).ok, false);
    assert.equal(JSON.stringify(host.configure('status')).includes(TOKEN), false);
    assert.notEqual((await persisted()).discordToken, TOKEN);
    const { invite } = await host.configure('discord:invite');
    const message = fake.event(`!pair ${invite.code}`, { at: Date.now() + 1 });
    fake.client.emit('messageCreate', message);
    await setImmediate();
    assert.equal((await host.configure('discord:approve', host.configure('status').discord.pending.id)).ok, true);
    assert.deepEqual((await persisted()).discordOwner, OWNER);
    assert.equal((await host.configure('discord:mode', 'instant')).ok, true);
    assert.equal(host.configure('status').discord.mode, 'instant');
    assert.equal((await persisted()).discordMode, undefined);
    assert.equal(host.configure('status').telegramConfigured, false);
    assert.equal((await host.configure('discord:stop')).ok, true);
    assert.equal(host.configure('status').discord.state, 'stopped');
    assert.equal(host.configure('status').discord.mode, 'review');
    assert.equal((await persisted()).discordOwner, null);
    assert.equal((await persisted()).discordOn, false);
    assert.ok(fake.isClosed());
  } finally { await host.close(); }
});
