import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createStudyDiscord } from '../desktop/study-discord.mjs';
import { createStudyTelegram } from '../desktop/study-telegram.mjs';
import { createStudyBridge } from '../src/core/study-bridge.mjs';
import { parseStudyInput } from '../src/core/study-bridge.mjs';
import { createInitialState } from '../src/core/workspace.mjs';
import { companionChatCommand, messagingPayload, nudgeAllowed, voiceAddressed } from '../src/companion/chat/commands.mjs';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz.testDE.abcdefghijklmnopqrstuvwxyz';
const USER = '245690395820195892';
const CHANNEL = '245690395820195895';
const BOT = '245690395820195894';
const practice = [
  ['Open Study', 'study'],
  ['Open Write', 'write'],
  ['Create a Science task: Review chapter 3', 'Review chapter 3'],
  ['Save a Science note: The shaded leaf stayed wet.', 'capture'],
  ['Start a 10-minute focus timer', 10],
];

test('practice lines keep the same parse results', () => {
  const snapshot = practice.map(([line]) => parseStudyInput(line));
  assert.equal(snapshot[0].action.view, 'study');
  assert.equal(snapshot[1].action.view, 'write');
  assert.equal(snapshot[2].action.title, 'Review chapter 3');
  assert.equal(snapshot[3].action.kind, 'capture');
  assert.equal(snapshot[4].action.minutes, 10);
  assert.equal(companionChatCommand('!confirm'), null);
  assert.equal(companionChatCommand('/edit corrected line', { prefix: '/' }), null);
  assert.equal(companionChatCommand('!pair abcdefghijklmnop'), null);
  assert.equal(voiceAddressed('pet hello'), true);
  assert.equal(voiceAddressed('!confirm'), false);
  assert.equal(voiceAddressed('Open Study'), false);
});

function snowflake(time, counter) {
  return (((BigInt(time) - 1420070400000n) << 22n) + counter).toString();
}

const VOICE_NOTE = { flags: 8192, attachments: [
  { id: '245690395820195897', content_type: 'audio/ogg', size: 3, duration_secs: 1, url: `https://cdn.discordapp.com/attachments/${CHANNEL}/245690395820195897/voice-message.ogg?ex=0&is=0&hm=0` },
] };

async function discordFixture(t, { ask, lowStim = [], transcribe, fetchImpl } = {}) {
  let time = Date.UTC(2026, 5, 2, 10);
  let counter = 0n;
  const messages = [];
  const calls = [];
  const client = new EventEmitter();
  client.login = async () => {
    client.user = { id: BOT, username: 'stillvoice_test' };
    client.emit('clientReady');
  };
  client.destroy = async () => {};
  const state = createInitialState();
  const bridge = createStudyBridge({
    now: () => time, state: () => state, save: () => {}, open: () => {}, onLowStim: on => lowStim.push(on),
  });
  const service = createStudyDiscord({
    createClient: async () => client, available: () => true, now: () => time,
    dispatch: async (source, request, context) => { calls.push({ source, request, context }); return bridge.dispatch(source, request, context); },
    companionAsk: ask,
    ...(transcribe ? { transcribe, fetchImpl, voiceAvailable: () => true } : {}),
  });
  t.after(() => service.stop());
  assert.equal(service.start({ token: TOKEN, owner: { userId: USER, channelId: CHANNEL, username: 'student' } }), true);
  await setImmediate();
  async function send(text, extra = {}) {
    time += 1000;
    counter += 1n;
    const id = snowflake(time, counter);
    client.emit('messageCreate', {
      id, content: text, type: extra.reply ? 19 : 0, channelId: extra.channelId || CHANNEL, guildId: extra.guildId ?? null,
      author: { id: extra.user || USER, username: 'student', bot: false },
      channel: { id: extra.channelId || CHANNEL, type: extra.channelType || 1, recipientId: extra.user || USER, async send(payload) {
        if (extra.failSend) { const error = new Error('429'); error.status = 429; error.retryAfter = 30; throw error; }
        counter += 1n;
        const sent = { ...payload, id: snowflake(time, counter) };
        messages.push(sent);
        return { id: sent.id };
      } },
      ...(extra.reply ? { reference: { channelId: CHANNEL, messageId: extra.reply } } : {}),
      ...(extra.voice || {}),
    });
    await setImmediate();
    await setImmediate();
  }
  return { service, messages, calls, lowStim, send, bridge, time: () => time };
}

test('discord companion commands stay out of the study parser', async t => {
  const seen = [];
  const f = await discordFixture(t, { ask: payload => { seen.push(payload); return 'Here. {"action":"snap"}'; } });
  await f.send('!pet');
  assert.equal(f.calls.length, 0);
  assert.equal(f.messages.at(-1).files[0].name, 'companion.png');
  await f.send('!pet the leaf dried');
  assert.match(f.messages.at(-1).content, /enough for now/);
  assert.equal(f.messages.at(-1).content.includes('action'), false);
  f.service.setMessaging(true);
  await f.send('!pet the leaf dried');
  assert.match(f.messages.at(-1).content, /AI reply/);
  assert.equal(f.messages.at(-1).content.includes('snap'), false);
  assert.equal(seen.at(-1).memories.length, 0);
  assert.equal(seen.at(-1).message, 'the leaf dried');
  await f.send('!pet I want to die');
  assert.match(f.messages.at(-1).content, /14416/);
  assert.equal(seen.length, 1);
  await f.send('!breathe wim');
  assert.match(f.messages.at(-1).content, /only on the PC/);
  await f.send('!breathe sigh');
  assert.match(f.messages.at(-1).content, /nose/);
  await f.send('!toomuch');
  assert.match(f.messages.at(-1).content, /!quiet/);
  await f.send('!stuck');
  assert.match(f.messages.at(-1).content, /Open Study/);
  assert.equal(f.calls.length, 0);
  await f.send('!quiet');
  assert.equal(f.lowStim.at(-1), true);
  assert.match(f.messages.at(-1).content, /Low-stim is on/);
  await f.send('!undo', { reply: f.messages.at(-1).id });
  assert.equal(f.lowStim.at(-1), false);
  await f.send('!pet', { guildId: '245690395820195899' });
  assert.equal(f.messages.at(-1).content.includes('Low-stim is off') || f.messages.at(-1).content.includes('undo'), true);
  const before = f.calls.length;
  await f.send('Open Study');
  assert.equal(f.calls.length, before + 1);
  assert.equal(f.calls.at(-1).request.text, 'Open Study');
});

test('a companion voice note gets a scripted reply and does not run', async t => {
  const f = await discordFixture(t, {
    transcribe: async () => 'pet hello from the note',
    fetchImpl: async () => new Response(Uint8Array.from([1, 2, 3])),
  });
  await f.send('', { voice: VOICE_NOTE });
  assert.equal(f.calls.length, 0);
  assert.match(f.messages.at(-1).content, /Transcript:/);
  assert.match(f.messages.at(-1).content, /enough for now/);
});

test('nudges, backoff, and revoke stop companion traffic', async t => {
  const f = await discordFixture(t);
  const day = Date.UTC(2026, 5, 2, 10);
  assert.equal(nudgeAllowed({ enabled: true, sentToday: 0, at: day, dnd: true }), false);
  assert.equal(nudgeAllowed({ enabled: true, sentToday: 6, at: day }), false);
  await f.send('!nudges on');
  assert.equal(f.service.noteFocusEnded({ dnd: true }), false);
  assert.equal(f.service.noteFocusEnded({ dnd: false }), true);
  f.service.revoke();
  await f.send('!pet');
  assert.equal(f.messages.some(message => message.content.includes('beside')), false);
  const paused = companionChatCommand('!pet', { at: 100, pauseUntil: 200, recent: [] });
  assert.equal(paused.backoff, true);
});

test('telegram companion text is handled before the study command', async t => {
  const dispatches = [];
  const sent = [];
  let waiting = [];
  const bridge = createStudyTelegram({
    now: () => Date.UTC(2026, 5, 2, 10),
    fetchImpl: async (url, options) => {
      const method = new URL(url).pathname.split('/').at(-1);
      const data = options.body ? JSON.parse(options.body) : {};
      if (method === 'sendMessage') sent.push(data.text);
      if (method === 'getUpdates') {
        return new Promise(resolve => waiting.push(resolve));
      }
      return Response.json({ ok: true, result: method === 'sendMessage' ? { message_id: sent.length + 10 } : [] });
    },
    dispatch: async (_source, request) => { dispatches.push(request); return { ok: true, message: 'Opened study.' }; },
    saveOffset: async () => {},
  });
  t.after(() => bridge.stop());
  const clock = Date.UTC(2026, 5, 2, 10);
  bridge.start({ token: '123456:synthetic-bot-token', offset: 1, owner: { chatId: '23', userId: '23' } });
  const release = updates => waiting.shift()(Response.json({ ok: true, result: updates }));
  for (let i = 0; i < 20 && !waiting.length; i += 1) await setImmediate();
  release([{
    update_id: 2,
    message: { message_id: 2, date: Math.floor(clock / 1000) + 1, text: '/pet', chat: { id: 23, type: 'private' }, from: { id: 23, is_bot: false } },
  }]);
  for (let i = 0; i < 40 && !sent.length; i += 1) await setImmediate();
  assert.equal(dispatches.length, 0);
  assert.match(sent.at(-1) || '', /here|beside|Companion/);
});

test('the messaging payload never includes memories', () => {
  const payload = messagingPayload({
    message: 'hello',
    memories: [{ text: 'secret jar', aiOk: true }],
    turns: [1, 2, 3, 4, 5, 6].map(index => ({ role: 'user', content: 'turn ' + index })),
  });
  assert.deepEqual(payload.memories, []);
  assert.equal(payload.turns.length <= 4, true);
  assert.equal(JSON.stringify(payload).includes('secret'), false);
});
