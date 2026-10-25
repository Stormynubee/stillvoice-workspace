import assert from 'node:assert/strict';
import test from 'node:test';
import { discordVoiceAttachment, downloadDiscordVoice } from '../desktop/study-discord-voice.mjs';
import { STUDY_VOICE_MAX_BYTES, STUDY_VOICE_MAX_SECONDS } from '../desktop/study-voice.mjs';

const channelId = '550000000000000003';
const id = '550000000000000004';
const path = `/attachments/${channelId}/${id}/voice%20message.ogg`;
const url = `https://cdn.discordapp.com${path}?ex=123&is=456&hm=secret-signature`;
const flag = 8192;
const attachment = { id, url, size: 3, content_type: 'audio/ogg', duration_secs: 1.25 };
const normalized = { url, size: attachment.size };
const voice = overrides => discordVoiceAttachment({ flags: flag, attachments: [attachment], channelId, ...overrides });
const never = () => new Promise(() => {});

test('accepts raw and SDK Discord voice attachments without dropping the signed query', () => {
  assert.deepEqual(voice(), normalized);
  const { content_type: contentType, duration_secs: duration, ...base } = attachment;
  assert.deepEqual(voice({
    flags: { bitfield: flag | 4 },
    attachments: new Map([[id, { ...base, contentType, duration }]]),
  }), normalized);
});

test('requires a native voice flag and exactly one attachment', () => {
  for (const flags of [undefined, '8192', 4, Infinity, -1, 8192.25, { bitfield: 0 }]) {
    assert.equal(voice({ flags }), null);
  }
  for (const attachments of [undefined, [], new Map(), [attachment, attachment]]) {
    assert.equal(voice({ attachments }), null);
  }
});

test('checks audio type, duration, and byte metadata', () => {
  for (const invalid of [
    { id: null }, { content_type: 'video/ogg' }, { content_type: 'text/plain' },
    { size: 0 }, { size: STUDY_VOICE_MAX_BYTES + 1 }, { size: '3' }, { size: 1.25 },
    { duration_secs: 0 }, { duration_secs: -1 }, { duration_secs: Infinity },
    { duration_secs: STUDY_VOICE_MAX_SECONDS + 0.001 }, { duration_secs: '1' },
  ]) {
    assert.equal(voice({ attachments: [{ ...attachment, ...invalid }] }), null);
  }
  assert.deepEqual(voice({ attachments: [{
    ...attachment, size: STUDY_VOICE_MAX_BYTES, duration_secs: STUDY_VOICE_MAX_SECONDS,
  }] }), { url, size: STUDY_VOICE_MAX_BYTES });
});

test('requires the Discord CDN and a path matching both attachment and channel IDs', () => {
  for (const badUrl of [
    `http://cdn.discordapp.com${path}`,
    `https://cdn.discordapp.com.evil.example${path}`,
    `https://cdn.discordapp.com@evil.example${path}`,
    `https://user:pass@cdn.discordapp.com${path}`,
    `https://@cdn.discordapp.com${path}`,
    `https://cdn.discordapp.com:444${path}`,
    `https://media.discordapp.net${path}`,
    `https://cdn.discordapp.com${path}#fragment`,
    `https://cdn.discordapp.com${path}\n`,
    `https://cdn.discordapp.com${path}/extra`,
    `https://cdn.discordapp.com/extra/..${path}`,
    `https://cdn.discordapp.com/attachments/1/${id}/voice.ogg`,
    `https://cdn.discordapp.com/attachments/${channelId}/1/voice.ogg`,
    `https://cdn.discordapp.com/attachments/${channelId}/${id}/`,
    `https://cdn.discordapp.com/attachments/${channelId}/${id}/%2e%2e`,
    `https://cdn.discordapp.com/attachments/${channelId}/${id}/a%2fb.ogg`,
    `https://cdn.discordapp.com/attachments/${channelId}/${id}/a\\b.ogg`,
  ]) {
    assert.equal(voice({ attachments: [{ ...attachment, url: badUrl }] }), null, badUrl);
  }
});

test('downloads to a Buffer without credentials or redirects', async () => {
  const result = await downloadDiscordVoice(normalized, { fetchImpl: async (target, options) => {
    assert.equal(target, url);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers, undefined);
    return new Response(new Uint8Array([0, 1, 2]));
  } });
  assert.deepEqual(result, Buffer.from([0, 1, 2]));
});

test('rejects unsafe input and redirect responses while keeping URL details out of errors', async () => {
  await assert.rejects(downloadDiscordVoice({ ...normalized, url: 'https://other.example/file' }, {
    fetchImpl: () => assert.fail('unsafe request'),
  }), { message: 'Invalid Discord voice attachment.' });
  for (const fetchImpl of [
    () => Response.redirect(url),
    () => Object.defineProperty(new Response('redirected'), 'redirected', { value: true }),
    () => Object.defineProperty(new Response('different URL'), 'url', { value: 'https://other.example/file' }),
    () => { throw new Error(`Network error at ${url}`); },
  ]) {
    await assert.rejects(downloadDiscordVoice(normalized, { fetchImpl }), {
      message: 'Could not download Discord voice.',
    });
  }
});

test('enforces the actual streamed byte cap even if the declared sizes are smaller', async () => {
  const chunk = new Uint8Array(STUDY_VOICE_MAX_BYTES / 2);
  const exact = new ReadableStream({ start(controller) {
    controller.enqueue(chunk);
    controller.enqueue(chunk);
    controller.close();
  } });
  const result = await downloadDiscordVoice(normalized, { fetchImpl: () => new Response(exact) });
  assert.equal(result.length, STUDY_VOICE_MAX_BYTES);

  let canceled = false;
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(STUDY_VOICE_MAX_BYTES));
      controller.enqueue(new Uint8Array([1]));
    },
    cancel() { canceled = true; return never(); },
  });
  await assert.rejects(downloadDiscordVoice(normalized, { fetchImpl: () => new Response(oversized, {
    headers: { 'content-length': '3' },
  }) }), { message: 'Could not download Discord voice.' });
  assert.equal(canceled, true);
});

test('rejects empty or oversized declared bodies and cancels unread bodies', async () => {
  let canceled = false;
  const body = new ReadableStream({ cancel() { canceled = true; } });
  await assert.rejects(downloadDiscordVoice(normalized, { fetchImpl: () => new Response(body, {
    headers: { 'content-length': String(STUDY_VOICE_MAX_BYTES + 1) },
  }) }), { message: 'Could not download Discord voice.' });
  assert.equal(canceled, true);
  await assert.rejects(downloadDiscordVoice(normalized, { fetchImpl: () => new Response('') }), {
    message: 'Could not download Discord voice.',
  });
});

test('aborts a stalled read and initiates cancellation without waiting for it', { timeout: 1000 }, async () => {
  const controller = new AbortController();
  let requestSignal;
  let canceled = false;
  const { promise: reading, resolve: onRead } = Promise.withResolvers();
  const body = new ReadableStream({
    pull() { onRead(); return never(); },
    cancel() { canceled = true; return never(); },
  }, { highWaterMark: 0 });
  const download = downloadDiscordVoice(normalized, { signal: controller.signal, fetchImpl: (_, options) => {
    requestSignal = options.signal;
    return new Response(body);
  } });
  await reading;
  controller.abort(new Error(url));
  await assert.rejects(download, { name: 'AbortError', message: 'Discord voice download canceled.' });
  assert.equal(requestSignal.aborted, true);
  assert.equal(canceled, true);
  assert.equal(body.locked, false);
});

test('times out a fetch that ignores its signal and cancels a late response', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { promise: response, resolve: respond } = Promise.withResolvers();
  let requestSignal;
  const download = downloadDiscordVoice(normalized, { fetchImpl: (_, options) => {
    requestSignal = options.signal;
    return response;
  } });
  const rejected = assert.rejects(download, { message: 'Discord voice download timed out.' });
  await Promise.resolve();
  t.mock.timers.tick(60_000);
  await rejected;
  assert.equal(requestSignal.aborted, true);
  const { promise: canceled, resolve: onCancel } = Promise.withResolvers();
  respond(new Response(new ReadableStream({ cancel() { onCancel(); } })));
  await canceled;
});
