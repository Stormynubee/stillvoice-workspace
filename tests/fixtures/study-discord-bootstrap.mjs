import assert from 'node:assert/strict';
import { app } from 'electron';
import { Collection, MessageFlagsBitField } from 'discord.js';
import { EventEmitter } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const desktop = name => new URL(`desktop/${name}.mjs`, root).href;
const fixtureModule = (name, override) => 'data:text/javascript,' + encodeURIComponent(
  `export * from ${JSON.stringify(desktop(name))};\n${override}`,
);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './study-discord-client.mjs' && context.parentURL === desktop('study-discord')) {
      return nextResolve(import.meta.url, context);
    }
    if (specifier === './study-voice.mjs' && context.parentURL === desktop('study-bridge-host')) {
      return nextResolve(fixtureModule('study-voice',
        'export const decodeStudyVoice = (...args) => globalThis.studyDiscordTest.decode(...args);'), context);
    }
    if (specifier === './speech.mjs' && context.parentURL === desktop('main')) {
      return nextResolve(fixtureModule('speech',
        'export function createSpeechService() { return globalThis.studyDiscordTest.speech; }'), context);
    }
    return nextResolve(specifier, context);
  },
});

const bot = { id: '550000000000000001', username: 'stillvoice_test_bot' };
const owner = { id: '550000000000000002', username: 'study_acceptance', bot: false };
const channelId = '550000000000000003';
const outbox = [];
const voiceEvents = [];
const clips = new Map();
const transcripts = new Map();
const waves = new WeakMap();
let current;
let sequence = 0n;

function snowflake() {
  // Discord derives freshness from the ID. A small clock lead avoids racing the
  // bridge's millisecond cutoff immediately after approving, locking or revoking.
  return ((BigInt(Date.now() + 100) - 1420070400000n) << 22n | (++sequence & 0x3fffffn)).toString();
}

function voiceAttachment(transcript) {
  const id = snowflake();
  const name = 'voice-message.ogg';
  const url = `https://cdn.discordapp.com/attachments/${channelId}/${id}/${name}`;
  const audio = Buffer.from(`OggS:${id}`);
  const attachment = { id, url, name, size: audio.length, contentType: 'audio/ogg', duration: 2, waveform: 'AA==' };
  clips.set(url, audio);
  transcripts.set(audio.toString('hex'), { id, transcript });
  return attachment;
}

// Keep real application networking intact, but never contact the attachment
// CDN from this acceptance test. Only registered fixture clips are returned.
const actualFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname !== 'cdn.discordapp.com') return actualFetch(input, options);
  const audio = clips.get(url.href);
  assert.ok(audio, `Unexpected Discord attachment URL: ${url.href}`);
  voiceEvents.push({ stage: 'fetch', id: url.pathname.split('/')[3] });
  return new Response(audio, { headers: { 'content-type': 'audio/ogg', 'content-length': String(audio.length) } });
};

const channel = {
  id: channelId,
  type: 1,
  recipientId: owner.id,
  async send({ content }) {
    const id = snowflake();
    outbox.push({ id, content });
    return { id };
  },
};

export async function createDiscordClient() {
  const client = new EventEmitter();
  client.channels = {
    cache: new Map(),
    async fetch(id) { return id === channelId ? channel : null; },
  };
  client.login = async () => {
    current = client;
    client.user = bot;
    client.emit('clientReady', client);
  };
  client.destroy = async () => {
    if (current === client) current = null;
    client.removeAllListeners();
  };
  return client;
}

// Electron launched this file directly, but the normal app resolves its build,
// metadata and resources relative to the project root. Seed only the decoder
// path in the disposable profile; the real host verifies this file exists and
// the renderer still configures and pairs Discord through production IPC.
app.setAppPath(fileURLToPath(root));
const userData = app.getPath('userData');
assert.ok(app.commandLine.hasSwitch('user-data-dir') && basename(userData).startsWith('stillvoice-discord-'),
  'Run the Discord fixture with the acceptance test’s disposable profile.');
const decoder = join(userData, 'ffmpeg.exe');
await mkdir(userData, { recursive: true });
await Promise.all([
  writeFile(decoder, 'Study Bridge acceptance fixture: never executed.', { flag: 'wx' }),
  writeFile(join(userData, 'study-bridge.json'), JSON.stringify({ decoder }), { flag: 'wx' }),
]);

// Playwright accesses this driver in the main process only. Neither the real
// renderer nor the production preload receives a test API.
globalThis.studyDiscordTest = {
  outbox,
  voiceEvents,
  async decode(buffer, { executable, signal }) {
    assert.equal(executable, decoder);
    signal.throwIfAborted();
    const clip = transcripts.get(Buffer.from(buffer).toString('hex'));
    assert.ok(clip, 'Voice decoding must receive the bytes downloaded from the fixture CDN');
    const wave = Buffer.from('Decoded fixture wave');
    waves.set(wave, clip);
    voiceEvents.push({ stage: 'decode', id: clip.id });
    return wave;
  },
  speech: {
    available: () => true,
    cancel: () => null,
    async transcribe(wave, { signal, profile }) {
      signal.throwIfAborted();
      assert.equal(profile, 'discord', 'Native Discord voice requests the enhanced speech profile');
      const clip = waves.get(wave);
      assert.ok(clip, 'Transcription must receive the output of the decoder');
      voiceEvents.push({ stage: 'transcribe', id: clip.id });
      return { text: clip.transcript };
    },
  },
  deliver({ content, id = snowflake(), replyTo, voice }) {
    const attachment = voice && voiceAttachment(voice.transcript);
    const flag = 8192; // Discord's IsVoiceMessage flag.
    const raw = voice?.raw;
    const emitted = raw ? current?.emit('raw', {
      t: 'MESSAGE_CREATE',
      d: {
        id, content, author: owner, channel_id: channelId, type: 0, flags: flag,
        // No channel_type or cached channel: the transport must resolve this DM.
        attachments: [{
          id: attachment.id, url: attachment.url, filename: attachment.name, size: attachment.size,
          content_type: attachment.contentType, duration_secs: attachment.duration, waveform: attachment.waveform,
        }],
      },
    }) : current?.emit('messageCreate', {
      id, content, author: owner, channel, channelId, guildId: null,
      type: replyTo ? 19 : 0,
      ...(replyTo ? { reference: { channelId, messageId: replyTo, type: 0 } } : {}),
      ...(attachment ? { flags: new MessageFlagsBitField(flag), attachments: new Collection([[attachment.id, attachment]]) } : {}),
    });
    if (!emitted) throw new Error('Fake Discord client is not listening');
    return id;
  },
};

await import(desktop('main'));
