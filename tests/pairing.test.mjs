import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { test } from 'node:test';
import { createStaticServer } from '../server/index.mjs';

async function runningServer(t, options = {}) {
  const dist = await mkdtemp(join(tmpdir(), 'stillvoice-pairing-test-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>StillVoice</title>');
  await mkdir(join(dist, 'assets'));
  await writeFile(join(dist, 'assets', 'clip.mp3'), 'abcdef');
  const server = createStaticServer({ dist, ...options });
  let request = (url, options) => inProcessRequest(server, url, options);
  if (process.env.STILLVOICE_HTTP_TEST === '1') {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const base = 'http://127.0.0.1:' + server.address().port;
    request = (url, options) => fetch(base + url, options);
  }
  return {
    request,
    async post(endpoint, body = {}, token, headers = {}) {
      const response = await request('/api/pair/' + endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...headers,
        },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    },
  };
}

function inProcessRequest(server, url, options = {}) {
  const request = Readable.from(options.body ? [Buffer.from(options.body)] : []);
  request.url = url;
  request.method = options.method ?? 'GET';
  request.headers = { host: '127.0.0.1', ...Object.fromEntries(new Headers(options.headers)) };
  request.socket = { remoteAddress: '127.0.0.1' };
  const chunks = [];
  const response = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  let status = 500;
  let headers;
  response.writeHead = (statusCode, responseHeaders) => {
    status = statusCode;
    headers = responseHeaders;
    response.headersSent = true;
  };
  return new Promise((resolve, reject) => {
    response.once('error', reject);
    response.once('finish', () => {
      resolve(new Response(Buffer.concat(chunks), { status, headers }));
    });
    server.emit('request', request, response);
  });
}

const snapshot = {
  app: 'notes',
  documentId: 'note-1',
  revision: 4,
  selectionStart: 0,
  selectionEnd: 1,
  canEdit: true,
  canUndo: true,
  canReadBack: true,
  timer: { phase: 'focus', mode: 'focus', status: 'running', remainingMs: 24_000, deadline: 52_000 },
  text: 'never shared',
};

test('host approves one companion, synchronizes a restricted snapshot, and can revoke access', async (t) => {
  const { post } = await runningServer(t);
  const host = (await post('host/start')).body;
  assert.match(host.code, /^\d{6}$/);
  const join = await post('phone/join', { code: host.code, deviceName: 'Phone' });
  assert.equal(join.status, 200);
  const phone = join.body;
  assert.equal((await post('phone/join', { code: host.code })).status, 404);
  assert.equal((await post('phone/command', { id: 'io-1', action: 'focus' }, phone.phoneToken)).status, 403);
  assert.equal((await post('phone/sync', {}, phone.phoneToken)).body.status, 'pending');
  const request = (await post('host/sync', { snapshot }, host.hostToken)).body.pending;
  assert.equal(request.deviceName, 'Phone');
  await post('host/approve', { requestId: request.id }, host.hostToken);
  const synced = (await post('phone/sync', {}, phone.phoneToken)).body;
  assert.equal(synced.status, 'connected');
  assert.equal(synced.snapshot.revision, 4);
  assert.equal(synced.snapshot.text, undefined);
  assert.deepEqual(synced.snapshot.timer, {
    phase: 'focus', mode: 'focus', status: 'running', remainingMs: 24_000, endsAt: 52_000,
  });
  await post('host/revoke', {}, host.hostToken);
  assert.equal((await post('phone/sync', {}, phone.phoneToken)).status, 401);
});

test('commands are restricted, revision-checked, delivered once per ID and acknowledged by the host', async (t) => {
  const { post } = await runningServer(t);
  const host = (await post('host/start')).body;
  const phone = (await post('phone/join', { inviteToken: host.inviteToken })).body;
  const request = (await post('host/sync', { snapshot }, host.hostToken)).body.pending;
  await post('host/approve', { requestId: request.id }, host.hostToken);
  const change = {
    id: 'insert-1',
    action: 'insert',
    payload: { text: 'Study notes' },
    documentId: 'note-1',
    baseRevision: 4,
    selectionStart: 0,
    selectionEnd: 1,
  };
  assert.equal((await post('phone/command', { ...change, action: 'arbitrary' }, phone.phoneToken)).status, 400);
  assert.equal((await post('phone/command', { ...change, baseRevision: 3 }, phone.phoneToken)).status, 409);
  assert.equal((await post('phone/command', { ...change, selectionEnd: 0 }, phone.phoneToken)).status, 409);
  assert.equal((await post('phone/command', change, phone.phoneToken)).status, 202);
  assert.equal((await post('phone/command', change, phone.phoneToken)).status, 202);
  assert.deepEqual((await post('host/sync', { snapshot }, host.hostToken)).body.commands, [change]);
  const done = await post('host/ack', { id: change.id, ok: true, snapshot: { ...snapshot, revision: 5 } }, host.hostToken);
  assert.equal(done.status, 200);
  assert.equal((await post('phone/command', change, phone.phoneToken)).status, 200);
  const phoneState = (await post('phone/sync', {}, phone.phoneToken)).body;
  assert.deepEqual(phoneState.result, { id: change.id, ok: true });
  assert.equal(phoneState.snapshot.revision, 5);
  assert.deepEqual((await post('host/sync', {}, host.hostToken)).body.commands, []);
});

test('pairing requests expire and cross-site requests cannot start a host', async (t) => {
  let time = 1234;
  const { post } = await runningServer(t, { now: () => time });
  assert.equal((await post('host/start', {}, undefined, { Origin: 'https://other.example' })).status, 403);
  const host = (await post('host/start')).body;
  time += 121_000;
  assert.equal((await post('phone/join', { inviteToken: host.inviteToken })).status, 404);
});

test('companion temporarily loses control when the host stops checking in and recovers when it returns', async (t) => {
  let time = 1234;
  const { post } = await runningServer(t, { now: () => time });
  const host = (await post('host/start')).body;
  const phone = (await post('phone/join', { inviteToken: host.inviteToken })).body;
  const request = (await post('host/sync', { snapshot }, host.hostToken)).body.pending;
  await post('host/approve', { requestId: request.id }, host.hostToken);
  time += 15_000;
  assert.equal((await post('phone/sync', {}, phone.phoneToken)).body.status, 'reconnecting');
  assert.equal((await post('phone/command', { id: 'io-new', action: 'focus' }, phone.phoneToken)).status, 409);
  await post('host/sync', { snapshot }, host.hostToken);
  assert.equal((await post('phone/sync', {}, phone.phoneToken)).body.status, 'connected');
  time += 121_000;
  assert.equal((await post('phone/sync', {}, phone.phoneToken)).status, 401);
});

test('serves the independent phone route and seekable static audio', async (t) => {
  const { request } = await runningServer(t);
  assert.match(await (await request('/phone')).text(), /StillVoice/);
  const seek = await request('/assets/clip.mp3', { headers: { Range: 'bytes=2-4' } });
  assert.equal(seek.status, 206);
  assert.equal(seek.headers.get('content-type'), 'audio/mpeg');
  assert.equal(await seek.text(), 'cde');
  assert.equal((await request('/.git/config')).status, 404);
  assert.equal((await request('/assets/missing.js')).status, 404);
});
