import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStudyProvider } from '../desktop/study-provider.mjs';

const fakeKey = 'synthetic-key-for-unit-tests';
const candidate = 'minimax/minimax-m4';
const baseline = 'minimax/minimax-m3.1-flash';
const input = { key: fakeKey, endpoint: 'provider', model: candidate, text: 'Open the study view.' };
const open = { kind: 'open', view: 'study' };

function completion(content, message = {}, choice = {}) {
  return { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content, ...message }, ...choice }] };
}

function response(content, message, choice) {
  return Response.json(completion(content, message, choice));
}

function usingResult(content, message, choice) {
  return createStudyProvider({ fetchImpl: async () => response(content, message, choice) });
}

test('posts only the system prompt and explicit instruction to the selected fixed endpoint', async () => {
  const calls = [];
  const provider = createStudyProvider({
    maxTokens: 192,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return response(JSON.stringify(open));
    },
  });
  assert.deepEqual(await provider.propose(input), open);
  assert.deepEqual(await provider.propose({ ...input, endpoint: 'moat', model: baseline }), open);
  assert.deepEqual(calls.map(call => call.url), [
    'https://api.commandcode.ai/provider/v1/chat/completions',
    'https://api.commandcode.ai/inference/v1/chat/completions',
  ]);
  for (const [index, { url, init }] of calls.entries()) {
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${fakeKey}`);
    assert.equal(new Headers(init.headers).get('content-type'), 'application/json');
    assert.ok(init.signal instanceof AbortSignal);
    const body = JSON.parse(init.body);
    assert.equal(body.model, [candidate, baseline][index]);
    assert.equal(body.max_tokens, 192);
    assert.equal(body.stream, false);
    assert.equal(body.n, 1);
    assert.equal(body.tools, undefined);
    assert.equal(body.messages.length, 2);
    assert.equal(body.messages[0].role, 'system');
    assert.deepEqual(body.messages[1], { role: 'user', content: input.text });
    assert.ok(!url.includes(fakeKey) && !init.body.includes(fakeKey));
  }
});

test('accepts only documented actions and literal JSON null', async () => {
  for (const action of [
    null,
    { kind: 'open', view: 'write' },
    { kind: 'open', view: 'focus' },
    { kind: 'focus', operation: 'start', minutes: 1 },
    { kind: 'focus', operation: 'pause' },
    { kind: 'focus', operation: 'resume' },
    { kind: 'capture', task: false },
    { kind: 'capture', course: 'Physics', title: 'Review Chapter 2: Motion', task: true, minutes: 20 },
  ]) {
    assert.deepEqual(await usingResult(`\n${JSON.stringify(action)} `).propose(input), action);
  }
});

test('rejects unknown, nested, ambiguous, malformed, and out-of-range model output', async () => {
  for (const action of [
    'open', [],
    { kind: 'Open', view: 'study' },
    { kind: 'open', view: 'terminal' },
    { kind: 'open', view: 'study', url: 'https://example.test' },
    { kind: 'open', view: 'study', file: 'anything' },
    { kind: 'open', view: { name: 'study' } },
    { kind: 'focus', operation: 'stop' },
    { kind: 'focus', operation: 'pause', minutes: 25 },
    { kind: 'focus', operation: 'resume', minutes: 120 },
    ...[0, 121, '25', 1.5, null].map(minutes => ({ kind: 'focus', operation: 'start', minutes })),
    { kind: 'task', title: 'Return the library book' },
    { kind: 'capture' },
    { kind: 'capture', task: 'true' },
    { kind: 'capture', task: false, note: 'private' },
    { kind: 'capture', task: false, body: 'private' },
    { kind: 'capture', task: true, course: '' },
    { kind: 'capture', task: true, course: 'x'.repeat(81) },
    { kind: 'capture', task: true, title: 'x'.repeat(101) },
    { kind: 'capture', task: true, title: 'one\ntwo' },
  ].map(value => JSON.stringify(value)).concat(
    '```json\nnull\n```', 'null\n{}', '',
    '{"kind":"open","view":{"secret":"note"},"view":"study"}',
    '{"kind":"open","view":"write","\\u0076iew":"study"}',
    '{"kind":"capture","task":false,"__proto__":{}}',
  )) {
    await assert.rejects(usingResult(action).propose(input), { code: 'INVALID_RESPONSE' });
  }
});

test('rejects incomplete completions, refused responses, tool output, and multiple candidates', async () => {
  const content = JSON.stringify(open);
  for (const body of [
    completion(content, {}, { finish_reason: 'length' }),
    completion(content, { role: 'user' }),
    completion(content, { refusal: 'refused' }),
    completion(content, { tool_calls: [{}] }),
    completion(content, { function_call: {} }),
    completion(null),
    completion([{ type: 'text', text: content }]),
    { choices: [] },
    { choices: [...completion(content).choices, ...completion(content).choices] },
  ]) {
    const provider = createStudyProvider({ fetchImpl: async () => Response.json(body) });
    await assert.rejects(provider.propose(input), { code: 'INVALID_RESPONSE' });
  }
});

test('rejects unsupported config and calls before any network request', async () => {
  const fetchImpl = () => assert.fail('invalid input reached fetch');
  for (const extra of [
    { timeoutMs: Infinity }, { timeoutMs: 30_001 }, { timeoutMs: 0 },
    { maxTokens: 0 }, { maxTokens: 1025 }, { maxResponseBytes: 131_073 },
    { maxInstructionBytes: 2049 }, { baseUrl: 'https://example.test' }, { fetchImpl: null },
  ]) {
    assert.throws(() => createStudyProvider({ fetchImpl, ...extra }), { code: 'INVALID_CONFIG' });
  }
  const provider = createStudyProvider({ fetchImpl, maxInstructionBytes: 24 });
  for (const extra of [
    { endpoint: 'https://api.commandcode.ai/provider/v1' }, { endpoint: '__proto__' },
    { model: 'anything-else' }, { key: '' }, { key: 'secret\r\nInjected: true' },
    { text: '' }, { text: 'é'.repeat(13) }, { text: `Open ${fakeKey}` },
    { signal: {} }, { note: 'private' }, { existingDraft: 'private' },
  ]) {
    await assert.rejects(provider.propose({ ...input, ...extra }), { code: 'INVALID_INPUT' });
  }
  await assert.rejects(createStudyProvider({ fetchImpl }).propose({
    ...input, text: `Open ${fakeKey}`,
  }), { code: 'INVALID_INPUT' });
});

test('keeps transport failures, provider errors, and reflected credentials out of results', async () => {
  const transport = createStudyProvider({ fetchImpl: async () => { throw new Error(fakeKey); } });
  await assert.rejects(transport.propose(input), error =>
    error.code === 'NETWORK_ERROR' && !JSON.stringify(error).includes(fakeKey)
    && !error.message.includes(fakeKey) && error.cause === undefined);
  for (const status of [301, 401, 403, 404, 429, 500]) {
    const provider = createStudyProvider({ fetchImpl: async () => new Response(fakeKey, { status }) });
    await assert.rejects(provider.propose(input), error =>
      error.code === 'HTTP_ERROR' && error.status === status && !error.message.includes(fakeKey));
  }
  const reflected = usingResult(`{"kind":"capture","task":true,"title":"\\u0073${fakeKey.slice(1)}"}`);
  await assert.rejects(reflected.propose(input), { code: 'INVALID_RESPONSE' });
});

test('rejects advertised and streaming response overflows and cancels body consumption', async () => {
  for (const advertised of [true, false]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(300));
        controller.enqueue(new Uint8Array(213));
      },
      cancel() { cancelled = true; },
    });
    const provider = createStudyProvider({
      maxResponseBytes: 512,
      fetchImpl: async () => new Response(body, {
        headers: advertised ? { 'content-length': '513' } : {},
      }),
    });
    await assert.rejects(provider.propose(input), { code: 'RESPONSE_TOO_LARGE' });
    assert.ok(cancelled);
  }
});

test('decodes UTF-8 across chunks and rejects invalid encoding', async () => {
  const action = { kind: 'capture', course: 'Français', task: false };
  const payload = new TextEncoder().encode(JSON.stringify(completion(JSON.stringify(action))));
  const position = payload.indexOf(0xc3) + 1;
  assert.ok(position > 0);
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(payload.slice(0, position));
      controller.enqueue(payload.slice(position));
      controller.close();
    },
  });
  assert.deepEqual(await createStudyProvider({ fetchImpl: async () => new Response(body) }).propose(input), action);
  await assert.rejects(createStudyProvider({
    fetchImpl: async () => new Response(new Uint8Array([0xc3, 0x20])),
  }).propose(input), { code: 'INVALID_RESPONSE' });
});

test('times out a pending fetch without retries even if the transport ignores abort', async () => {
  let transportSignal;
  let calls = 0;
  const provider = createStudyProvider({
    timeoutMs: 20,
    fetchImpl: (_url, init) => {
      calls += 1;
      transportSignal = init.signal;
      return new Promise(() => {});
    },
  });
  await assert.rejects(provider.propose(input), { code: 'TIMEOUT' });
  assert.equal(transportSignal.aborted, true);
  assert.equal(calls, 1);
});

test('uses the same deadline for the body and cancels a stalled stream', async () => {
  let cancelled = false;
  const provider = createStudyProvider({
    timeoutMs: 20,
    fetchImpl: async () => new Response(new ReadableStream({ cancel() { cancelled = true; } })),
  });
  await assert.rejects(provider.propose(input), { code: 'TIMEOUT' });
  assert.ok(cancelled);
});

test('honors caller cancellation without exposing abort reasons', async () => {
  const controller = new AbortController();
  let calls = 0;
  let transportSignal;
  const provider = createStudyProvider({
    fetchImpl: (_url, init) => {
      calls++;
      transportSignal = init.signal;
      return new Promise(() => {});
    },
  });
  const pending = provider.propose({ ...input, signal: controller.signal });
  controller.abort(fakeKey);
  await assert.rejects(pending, error => error.code === 'ABORTED' && !error.message.includes(fakeKey));
  await assert.rejects(provider.propose({ ...input, signal: controller.signal }), { code: 'ABORTED' });
  assert.equal(transportSignal.aborted, true);
  assert.equal(calls, 1);
});

test('benchmark runs the local parser offline and guards the paid and entitlement modes', () => {
  const script = fileURLToPath(new URL('../scripts/Bench-StudyProvider.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: {}, timeout: 5000 });
  const help = run();
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--offline/);
  assert.match(help.stdout, /--paid/);
  assert.match(help.stdout, /--check/);

  const offline = run('--offline');
  assert.equal(offline.status, 0, offline.stderr);
  assert.match(offline.stdout, /Deterministic parser: \d+\/\d+ exact/);

  const unsupported = run('--paid', '--endpoint=https://example.test');
  assert.notEqual(unsupported.status, 0);
  assert.doesNotMatch(unsupported.stderr, /not set/);
  for (const result of [run('--paid', '--endpoint=provider'), run('--check', '--endpoint=moat', `--model=${baseline}`)]) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /COMMAND_CODE_API_KEY is not set/);
  }
});
