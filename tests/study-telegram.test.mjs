import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';

const TOKEN = '123456:synthetic-bot-token';
const OWNER = { chatId: '23', userId: '23' };
const START = 1_800_000_000_000;
const MAX_BYTES = 512 * 1024;
const PREVIEW_ID = 'preview_a1b2c3d4e5';
const NEXT_ID = '17aebc4f-1766-4d55-ae72-44ead7a71b20';
const UNDO_ID = 'undo_a1b2c3d4e5f6';
const secretDraft = 'secret content from an existing draft';

function message(update_id, content, overrides = {}) {
  return {
    update_id,
    message: {
      message_id: update_id, date: START / 1000 + 1,
      chat: { id: 23, type: 'private' }, from: { id: 23, is_bot: false },
      ...(typeof content === 'string' ? { text: content } : content),
      ...overrides,
    },
  };
}

async function until(predicate, description = 'condition') {
  for (let i = 0; i < 500; i++) {
    if (predicate()) return;
    await setImmediate();
  }
  assert.fail(`Timed out waiting for ${description}`);
}

function envelope(result) {
  return Response.json({ ok: true, result });
}

async function harness(t, opts = {}) {
  const { createStudyTelegram } = await import('../desktop/study-telegram.mjs');
  const calls = [];
  const dispatches = [];
  const offsets = [];
  const waiting = [];
  let time = START;
  let sentMessageId = 100;
  const fetchImpl = async (url, { body, signal, redirect }) => {
    const address = new URL(url);
    assert.equal(address.origin, 'https://api.telegram.org');
    assert.equal(redirect, 'error');
    const file = address.pathname.startsWith('/file/');
    const method = file ? 'download' : address.pathname.split('/').at(-1);
    const data = body ? JSON.parse(body) : undefined;
    calls.push({ method, data, signal });
    const response = opts.response?.(method, data, signal);
    if (response !== undefined) return response;
    switch (method) {
      case 'getUpdates':
        return new Promise((resolve, reject) => {
          const abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, { once: true });
          waiting.push(updates => {
            signal.removeEventListener('abort', abort);
            resolve(envelope(updates));
          });
        });
      case 'sendMessage':
        return envelope({ message_id: ++sentMessageId });
      case 'answerCallbackQuery':
        return envelope(true);
      default:
        assert.fail(`Unexpected Telegram method ${method}`);
    }
  };
  const bridge = createStudyTelegram({
    fetchImpl, now: () => time, retryBaseMs: 1,
    dispatch: async (source, request) => {
      dispatches.push({ source, request, saved: offsets.at(-1) });
      if (opts.dispatch) return opts.dispatch(request);
      if (request.type === 'propose' || request.type === 'replace') {
        return {
          ok: true,
          message: secretDraft,
          preview: {
            action: { kind: 'capture', task: false, title: request.text }, note: request.text,
            id: request.type === 'propose' ? PREVIEW_ID : NEXT_ID,
          },
        };
      }
      return { ok: true, ...(request.type === 'confirm' && { undoId: UNDO_ID }) };
    },
    saveOffset: async offset => {
      await opts.saveOffset?.(offset);
      offsets.push(offset);
    },
    ...(opts.transcribe && { transcribe: opts.transcribe }),
  });
  t.after(() => bridge.stop());
  bridge.start({ token: TOKEN, offset: opts.offset, owner: opts.unpaired ? undefined : OWNER });
  time += 2000;
  const lastPoll = () => calls.findLast(call => call.method === 'getUpdates');
  return {
    bridge, calls, offsets, dispatches,
    time: () => time,
    advance: ms => { time += ms; },
    sends: () => calls.filter(({ method }) => method === 'sendMessage').map(({ data }) => data),
    lastPoll,
    async push(...updates) {
      await until(() => waiting.length, 'Telegram long poll');
      waiting.shift()(updates);
      await until(() => waiting.length, 'next Telegram long poll');
    },
  };
}

test('checkpoints updates before routing and rejects private sender mismatches, groups, forwards and startup backlog', async t => {
  const { push, dispatches, offsets, sends, lastPoll } = await harness(t, { offset: 10 });
  assert.equal(lastPoll().data.offset, 10);
  assert.deepEqual(lastPoll().data.allowed_updates, ['message', 'callback_query']);
  await push(
    message(9, 'below saved offset'),
    message(10, 'backlog', { date: START / 1000 }),
    message(11, 'impersonation', { from: { id: 55, is_bot: false } }),
    message(12, 'other chat', { chat: { type: 'private', id: 91 } }),
    message(13, 'group', { chat: { type: 'group', id: 23 } }),
    message(14, 'forward', { forward_origin: { type: 'hidden_user' } }),
    message(15, 'anonymous sender', { sender_chat: { id: 23 } }),
    message(16, 'via bot', { via_bot: { id: 123 } }),
    message(17, 'my current note'),
    message(17, 'duplicate'),
  );
  assert.deepEqual(offsets, [11, 12, 13, 14, 15, 16, 17, 18]);
  assert.deepEqual(dispatches, [{
    source: 'telegram:23', request: { v: 1, type: 'propose', text: 'my current note' }, saved: 18,
  }]);
  assert.equal(lastPoll().data.offset, 18);
  assert.match(sends()[0].text, /my current note/);
  assert.doesNotMatch(sends()[0].text, /secret content/);
});

test('a failed checkpoint blocks dispatch until Telegram redelivers and the checkpoint succeeds', async t => {
  let fail = true;
  const { push, dispatches, offsets, lastPoll } = await harness(t, {
    saveOffset: offset => {
      assert.equal(offset, 2);
      if (fail) throw new Error(TOKEN);
    },
  });
  await push(message(1, 'draft a note'));
  assert.equal(dispatches.length, 0);
  assert.equal(lastPoll().data.offset, 0);
  fail = false;
  await push(message(1, 'draft a note'));
  assert.deepEqual(offsets, [2]);
  assert.equal(dispatches[0].saved, 2);
});

test('pairs one private identity only after an exact, unexpired PC approval', async t => {
  const { bridge, push, advance, time, sends, dispatches } = await harness(t, { unpaired: true });
  const old = bridge.invite();
  await push(message(1, `/start ${old.code}`));
  const oldRequest = bridge.pending();
  assert.notEqual(oldRequest, null);
  assert.equal(bridge.status().owner, null);
  advance(old.expiresAt - time());
  assert.equal(bridge.approve(oldRequest.requestId), null);
  const invite = bridge.invite();
  const date = Math.floor(time() / 1000);
  await push(
    message(2, `/start ${invite.code}`, { date, chat: { id: 24, type: 'private' } }),
    message(3, `/start ${invite.code}`, { date }),
    message(4, 'request before approval', { date }),
  );
  const current = bridge.pending();
  assert.deepEqual({ chatId: current.chatId, userId: current.userId }, OWNER);
  assert.equal(bridge.approve(oldRequest.requestId), null);
  assert.equal(dispatches.length, 0);
  assert.deepEqual(bridge.approve(current.requestId), OWNER);
  assert.equal(bridge.pending(), null);
  assert.equal(bridge.invite(), null);
  await push(
    message(5, 'queued before approval', { date }),
    message(6, 'request after approval', { date: date + 1 }),
  );
  assert.equal(dispatches[0].request.text, 'request after approval');
  assert.equal(bridge.revoke(), true);
  await push(message(7, 'request after revocation', { date: date + 1 }));
  assert.equal(dispatches.length, 1);
  assert.equal(sends().some(send => send.text.includes(invite.code)), false);
});

test('commands and buttons are bound to their exact preview or undo receipt', async t => {
  const { push, dispatches, sends, calls } = await harness(t);
  await push(message(1, 'first request'));
  const [first] = sends();
  const oldConfirm = first.reply_markup.inline_keyboard[0][0].callback_data;
  const callback = (update_id, data, message_id, from = 23) => ({
    update_id,
    callback_query: {
      id: `${update_id}`, from: { id: from, is_bot: false }, data,
      message: { message_id, date: START / 1000 + 2, chat: { id: 23, type: 'private' } },
    },
  });
  await push(message(2, '/edit revised text', { reply_to_message: { message_id: 101 } }));
  const newConfirm = sends().at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  assert.notEqual(oldConfirm, newConfirm);
  await push(
    callback(3, oldConfirm, 101),
    callback(4, newConfirm, 101),
    callback(5, newConfirm, 102, 99),
    message(6, '/confirm'),
    message(7, '/cancel', { reply_to_message: { message_id: 101 } }),
  );
  assert.equal(dispatches.length, 2);
  assert.match(calls.find(call => call.data?.callback_query_id === '3').data.text, /no longer current/i);
  assert.equal(calls.some(call => call.data?.callback_query_id === '5'), false);
  await push(callback(8, newConfirm, 102), callback(9, newConfirm, 102));
  const receiptMessageId = 100 + sends().length;
  await push(
    message(10, '/undo', { reply_to_message: { message_id: 102 } }),
    message(11, '/undo', { reply_to_message: { message_id: receiptMessageId } }),
  );
  assert.deepEqual(dispatches.map(x => x.request), [
    { v: 1, type: 'propose', text: 'first request' },
    { v: 1, type: 'replace', id: PREVIEW_ID, text: 'revised text' },
    { v: 1, type: 'confirm', id: NEXT_ID },
    { v: 1, type: 'undo', id: UNDO_ID },
  ]);
});

test('shows structured approved effects and keeps the real pending preview usable after a rejected request', async t => {
  const { createStudyBridge } = await import('../src/core/study-bridge.mjs');
  const { publicStudyResult } = await import('../server/study-wire.mjs');
  const { createInitialState } = await import('../src/core/workspace.mjs');
  let state = createInitialState();
  const service = createStudyBridge({
    now: () => START + 2000, id: () => PREVIEW_ID, state: () => state,
    save: next => { state = next; }, open: () => {},
  });
  const { push, dispatches, sends } = await harness(t, {
    dispatch: async request => publicStudyResult(await service.dispatch('telegram:23', request)),
  });
  await push(message(1, 'Start a ten minute focus timer'));
  assert.match(sends()[0].text, /start.*focus/i);
  assert.match(sends()[0].text, /10 minutes/i);
  await push(message(2, 'Open Study'));
  assert.match(sends().at(-1).text, /current preview/i);
  await push(message(3, '/confirm', { reply_to_message: { message_id: 101 } }));
  assert.equal(dispatches.at(-1).request.id, PREVIEW_ID);
  assert.equal(state.focus.status, 'running');
});

test('a punctuation-free spoken note can be reviewed and confirmed; duplicate delivery cannot save twice', async t => {
  const { createStudyBridge } = await import('../src/core/study-bridge.mjs');
  const { createInitialState } = await import('../src/core/workspace.mjs');
  let state = createInitialState();
  const before = state;
  const service = createStudyBridge({ now: () => START + 2000, state: () => state, save: next => { state = next; }, open() {} });
  const transcript = 'save this as a Science note compare shade and sunlight make it a task and start a ten minute focus session';
  const { push, sends } = await harness(t, {
    response(method) {
      if (method === 'getFile') return envelope({ file_path: 'voice/short.oga' });
      if (method === 'download') return new Response(new Uint8Array([79, 103, 103, 83]));
    },
    transcribe: async () => transcript,
    dispatch: request => service.dispatch('telegram:23', request),
  });
  await push(message(1, { voice: { duration: 7, file_id: 'short' } }));
  assert.equal(state, before);
  assert.match(sends()[0].text, /Note: compare shade and sunlight\./);
  assert.match(sends()[0].text, /10 minutes/);
  const confirm = message(2, '/confirm', { reply_to_message: { message_id: 101 } });
  await push(confirm, confirm);
  assert.equal(state.drafts.length, before.drafts.length + 1);
  assert.equal(state.tasks.length, before.tasks.length + 1);
  assert.equal(state.tasks.at(-1).draftId, state.drafts.at(-1).id);
  assert.equal(state.focus.durationMs, 600_000);
  assert.match(sends().at(-1).text, /Focus started/);
});

test('does not send free-form routing messages or actions as Telegram output', async t => {
  const { push, sends } = await harness(t, {
    dispatch: request => ({ ok: true, message: secretDraft,
      preview: { id: PREVIEW_ID, action: { kind: secretDraft }, note: request.text },
    }),
  });
  await push(message(1, 'legitimate note'));
  assert.equal(sends().length, 1);
  assert.doesNotMatch(sends()[0].text, /secret content/);
  assert.equal(sends()[0].reply_markup, undefined);
});

test('withholds confirmation if the preview includes content the sender cannot review', async t => {
  const { dispatches, push, sends } = await harness(t, {
    dispatch: () => ({ ok: true, preview: {
      id: PREVIEW_ID, action: { kind: 'capture', task: false, title: secretDraft }, note: secretDraft,
    } }),
  });
  await push(message(1, 'Save a Science note'));
  assert.doesNotMatch(sends()[0].text, /secret content/);
  assert.deepEqual(sends()[0].reply_markup.inline_keyboard.flat().map(button => button.text), ['Cancel']);
  await push(message(2, '/confirm', { reply_to_message: { message_id: 101 } }));
  assert.equal(dispatches.length, 1);
});

test('requires PC review of a PC-edited preview, then only relays its exact resolution', async t => {
  const { bridge, push, sends, dispatches } = await harness(t);
  await push(message(1, 'first request'));
  const old = sends()[0].reply_markup.inline_keyboard[0][0].callback_data;
  const pcEdit = {
    ok: true, preview: { id: NEXT_ID, action: { kind: 'capture', task: false, title: secretDraft }, note: secretDraft },
  };
  assert.equal(await bridge.publish('telegram:99', PREVIEW_ID, pcEdit), false);
  assert.equal(await bridge.publish('telegram:23', PREVIEW_ID, pcEdit), true);
  assert.match(sends().at(-1).text, /review.*PC/i);
  assert.doesNotMatch(sends().at(-1).text, /secret content/);
  assert.equal(sends().at(-1).reply_markup, undefined);
  await push({
    update_id: 2,
    callback_query: {
      id: 'opaque-callback-id', from: { id: 23, is_bot: false }, data: old,
      message: { message_id: 101, date: START / 1000 + 1, chat: { id: 23, type: 'private' } },
    },
  });
  assert.equal(dispatches.length, 1);
  assert.equal(await bridge.publish('telegram:23', PREVIEW_ID, { ok: true, undoId: UNDO_ID }), false);
  assert.equal(await bridge.publish('telegram:23', NEXT_ID, { ok: true, undoId: UNDO_ID }), true);
  await push(message(3, '/undo', { reply_to_message: { message_id: 103 } }));
  assert.deepEqual(dispatches.at(-1).request, { v: 1, type: 'undo', id: UNDO_ID });
});

test('bounds voice metadata and streamed downloads; routes only the resulting transcript', async t => {
  const { push, dispatches, calls, sends } = await harness(t, {
    response(method, data) {
      if (method === 'getFile') {
        if (data.file_id === 'bad_path') return envelope({ file_path: '../bot/secret' });
        if (data.file_id === 'large_file') return envelope({ file_path: 'voice/large.oga', file_size: MAX_BYTES + 1 });
        return envelope({ file_path: `voice/${data.file_id}.oga` });
      }
      if (method === 'download') {
        if (calls.filter(call => call.method === 'download').length === 1) {
          return new Response(new Uint8Array(MAX_BYTES + 1));
        }
        return new Response(new Uint8Array([79, 103, 103, 83]));
      }
    },
    transcribe(bytes, { signal }) {
      assert.equal(signal.aborted, false);
      assert.deepEqual(bytes, Buffer.from('OggS'));
      return 'transcribed current request';
    },
  });
  const voice = (id, file_id, overrides) => message(id, { voice: { duration: 10, file_size: 100, file_id, ...overrides } });
  await push(
    voice(1, 'too_long', { duration: 16 }),
    voice(2, 'oversize', { file_size: MAX_BYTES + 1 }),
    voice(3, 'bad_path'),
    voice(4, 'large_file'),
    voice(5, 'stream_overflow'),
    voice(6, 'valid'),
  );
  assert.deepEqual(calls.filter(call => call.method === 'getFile').map(call => call.data.file_id),
    ['bad_path', 'large_file', 'stream_overflow', 'valid']);
  assert.equal(calls.filter(call => call.method === 'download').length, 2);
  assert.equal(dispatches.length, 1);
  assert.equal(dispatches[0].request.text, 'transcribed current request');
  assert.equal(sends().length, 6);
  assert.doesNotMatch(JSON.stringify(sends()), /bot\/secret|valid\.oga|synthetic-bot-token/);
});

test('revoking access aborts in-flight transcription without routing or replying', async t => {
  let transcriptionSignal;
  const { bridge, push, dispatches, sends } = await harness(t, {
    response(method) {
      if (method === 'getFile') return envelope({ file_path: 'voice/file.oga' });
      if (method === 'download') return new Response(new Uint8Array([79, 103, 103, 83]));
    },
    transcribe(_bytes, { signal }) {
      transcriptionSignal = signal;
      return new Promise(() => {});
    },
  });
  const processing = push(message(1, { voice: { duration: 1, file_id: 'clip' } }));
  await until(() => transcriptionSignal, 'in-flight transcription');
  bridge.revoke();
  await processing;
  assert.equal(transcriptionSignal.aborted, true);
  assert.deepEqual(dispatches, []);
  assert.deepEqual(sends(), []);
});

test('429 retry waits and shutdown aborts the next long poll', async t => {
  let attempts = 0;
  const { bridge, lastPoll } = await harness(t, {
    response(method) {
      if (method === 'getUpdates' && ++attempts === 1) {
        return Response.json({ ok: false, error_code: 429, parameters: { retry_after: 60 }, description: TOKEN },
          { status: 429 });
      }
    },
  });
  await until(() => bridge.status().state === 'retrying');
  assert.equal(attempts, 1);
  assert.doesNotMatch(JSON.stringify(bridge.status()), /synthetic-bot-token/);
  await bridge.stop();
  assert.equal(attempts, 1);
  bridge.start({ token: TOKEN, owner: OWNER });
  await until(() => attempts === 2);
  const { signal } = lastPoll();
  await bridge.stop();
  assert.equal(signal.aborted, true);
  assert.equal(bridge.status().state, 'stopped');
});

test('decoder rejects non-Opus, over-limit, relative executable paths and already-aborted work', async () => {
  const { decodeStudyVoice } = await import('../desktop/study-voice.mjs');
  const opus = Buffer.from('4f6767530002000000000000000000000000000000000000000001134f707573486561640101000080bb0000000000', 'hex');
  await assert.rejects(decodeStudyVoice(Buffer.from('not ogg'), { executable: process.execPath }), /Ogg Opus/i);
  await assert.rejects(decodeStudyVoice(Buffer.alloc(MAX_BYTES + 1), { executable: process.execPath }), /512 KiB/i);
  await assert.rejects(decodeStudyVoice(opus, { executable: 'ffmpeg.exe' }), /absolute/i);
  await assert.rejects(decodeStudyVoice(opus, {
    executable: process.execPath, signal: AbortSignal.abort(new Error(TOKEN)),
  }), { name: 'AbortError' });
});

test('FFmpeg decodes a bounded in-memory voice clip into a standard PCM WAV and rejects real over-duration clips', async t => {
  let ffmpeg = process.env.STUDY_TEST_FFMPEG;
  if (!ffmpeg) {
    const lookup = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['ffmpeg'], { encoding: 'utf8' });
    ffmpeg = lookup.stdout?.split(/\r?\n/)[0];
  }
  if (!ffmpeg || !isAbsolute(ffmpeg)) return t.skip('An installed FFmpeg is needed for the real decode check');
  const { decodeStudyVoice } = await import('../desktop/study-voice.mjs');
  const encode = seconds => {
    const result = spawnSync(ffmpeg, [
      '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', String(seconds),
      '-c:a', 'libopus', '-f', 'ogg', 'pipe:1',
    ], { maxBuffer: MAX_BYTES, timeout: 5000, windowsHide: true });
    assert.equal(result.status, 0, result.stderr?.toString());
    return result.stdout;
  };
  const wav = await decodeStudyVoice(encode(0.25), { executable: ffmpeg });
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(40), 8000);
  await assert.rejects(decodeStudyVoice(encode(16), { executable: ffmpeg }), /15 seconds/i);
});
