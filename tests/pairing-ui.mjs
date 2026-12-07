import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createPairingMiddleware } from '../server/pairing.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://127.0.0.1:42913';
const relay = createPairingMiddleware();
const fixture = `
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { usePairing, Connect, PhoneMode } from './src/connect/index.jsx';
import { useStudyBridge } from './src/connect/useStudyBridge.jsx';
import { createInitialState } from './src/core/workspace.mjs';
let workspace = createInitialState();
function Host() {
  const [value, setValue] = useState('');
  const [revision, setRevision] = useState(1);
  const [stored, store] = useState(workspace);
  const study = useStudyBridge({ state: () => workspace, save: next => { workspace = next; store(next); },
    open: () => {}, available: true });
  const snapshot = {
    app: 'notes', documentId: 'note', revision,
    canEdit: true, canUndo: Boolean(value), canReadBack: true,
    selectionStart: value.length, selectionEnd: value.length,
  };
  const pairing = usePairing({
    snapshot,
    studyView: study.viewFor,
    onDisconnect: study.clear,
    async onCommand(command, _snapshot, source) {
      if (command.action === 'study') {
        const result = await study.send(command.payload, source);
        return { ...result, study: result };
      }
      const next = command.action === 'insert' ? value + command.payload.text : '';
      setValue(next);
      setRevision(revision + 1);
      return { ok: true, snapshot: { ...snapshot, revision: revision + 1, selectionStart: next.length, selectionEnd: next.length } };
    },
  });
  return <><Connect pairing={pairing} study={study} /><output data-testid="host-note">{value}</output>
    <output data-testid="capture">{JSON.stringify({ drafts: stored.drafts, tasks: stored.tasks, focus: stored.focus })}</output></>;
}
createRoot(document.getElementById('root')).render(location.pathname === '/phone' ? <PhoneMode /> : <Host />);
`;

const { outputFiles } = await build({
  stdin: { contents: fixture, resolveDir: project, sourcefile: 'pairing-fixture.jsx', loader: 'jsx' },
  jsx: 'automatic',
  format: 'iife',
  bundle: true,
  write: false,
  outdir: project,
  define: { 'process.env.NODE_ENV': '"production"' },
});
const script = outputFiles.find((file) => file.path.endsWith('.js')).text;
const style = outputFiles.find((file) => file.path.endsWith('.css')).text;
const html = '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>';

function runRelay(browserRequest) {
  const body = browserRequest.postDataBuffer();
  const request = Readable.from(body ? [body] : []);
  request.url = new URL(browserRequest.url()).pathname;
  request.method = browserRequest.method();
  request.headers = { host: new URL(origin).host, ...browserRequest.headers() };
  request.socket = { remoteAddress: '127.0.0.1' };
  const chunks = [];
  let status;
  let headers;
  const response = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  response.writeHead = (statusCode, responseHeaders) => {
    status = statusCode;
    headers = responseHeaders;
  };
  return new Promise((resolve, reject) => {
    response.once('error', reject);
    response.once('finish', () => resolve({ status, headers, body: Buffer.concat(chunks) }));
    void relay(request, response, () => reject(new Error('Invalid relay route'))).catch(reject);
  });
}

const browser = await chromium.launch({ channel: process.env.STILLVOICE_CHROME_CHANNEL || 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(origin + '/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/pair/')) {
      const result = await runRelay(route.request());
      if (result.status >= 400 && result.status !== 401) {
        process.stderr.write(url.pathname + ' returned ' + result.status + '\n');
      }
      return route.fulfill(result);
    }
    if (url.pathname === '/bundle.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    if (url.pathname === '/style.css') return route.fulfill({ contentType: 'text/css', body: style });
    return route.fulfill({ contentType: 'text/html', body: html });
  });
  const host = await context.newPage();
  const phone = await context.newPage();
  for (const page of [host, phone]) page.on('pageerror', (error) => process.stderr.write(error.message + '\n'));
  phone.on('requestfailed', (request) => process.stderr.write(new URL(request.url()).pathname + ': ' + request.failure()?.errorText + '\n'));
  phone.setDefaultTimeout(5000);
  host.setDefaultTimeout(5000);
  await host.goto(origin);
  await host.getByRole('button', { name: 'Create pairing code' }).click();
  const code = await host.locator('.sv-pair-code').textContent();
  assert.match(code, /^\d{6}$/);
  await host.getByRole('img', { name: 'Scan to request a companion connection' }).waitFor();
  await phone.goto(origin + '/phone');
  await phone.getByLabel('Pairing code from the PC').fill(code);
  await phone.getByRole('button', { name: 'Request connection' }).click();
  await phone.getByText('Approve the connection on the PC to continue.').waitFor().catch(async (error) => {
    process.stderr.write(await phone.locator('main').innerText() + '\n');
    throw error;
  });
  await host.getByRole('button', { name: 'Approve connection' }).click();
  const draft = phone.getByLabel('Text to insert');
  await draft.fill('Example homework note');
  await phone.getByRole('button', { name: 'Insert on PC' }).click();
  await phone.getByText('Received on the PC.').waitFor();
  assert.equal(await host.getByTestId('host-note').textContent(), 'Example homework note');
  await phone.getByRole('button', { name: 'Undo on PC' }).click();
  await phone.getByText('Received on the PC.').waitFor();
  assert.equal(await host.getByTestId('host-note').textContent(), '');
  const readCapture = async () => JSON.parse(await host.getByTestId('capture').textContent());
  const baseline = await readCapture();
  await phone.getByRole('button', { name: 'Use example request' }).click();
  await phone.getByRole('button', { name: 'Preview request' }).click();
  await phone.getByRole('heading', { name: 'Review before applying' }).waitFor();
  assert.deepEqual(await readCapture(), baseline);
  await phone.getByRole('button', { name: 'Edit preview' }).click();
  await phone.getByLabel('Note title').fill('Evaporation comparison');
  await phone.getByRole('button', { name: 'Update preview' }).click();
  await phone.getByText('Evaporation comparison · Science', { exact: true }).waitFor();
  await phone.getByRole('button', { name: 'Confirm Study action' }).click();
  await phone.getByText('Note and linked Study task saved. Focus started.', { exact: true }).waitFor();
  const saved = await readCapture();
  assert.equal(saved.drafts.length, baseline.drafts.length + 1);
  assert.equal(saved.tasks.length, baseline.tasks.length + 1);
  assert.equal(saved.tasks.at(-1).draftId, saved.drafts.at(-1).id);
  assert.equal(saved.drafts.at(-1).title, 'Evaporation comparison');
  assert.equal(saved.focus.durationMs, 600_000);
  await phone.getByRole('button', { name: 'Undo Study capture' }).click();
  await phone.getByText('Note and any linked task undone. The timer was not changed.', { exact: true }).waitFor();
  const restored = await readCapture();
  assert.deepEqual(restored.drafts, baseline.drafts);
  assert.deepEqual(restored.tasks, baseline.tasks);
  assert.deepEqual(restored.focus, saved.focus);
  await phone.getByLabel('Study request').fill('Pause focus');
  await phone.getByRole('button', { name: 'Preview request' }).click();
  await phone.getByRole('heading', { name: 'Review before applying' }).waitFor();
  await host.getByRole('button', { name: 'Cancel preview' }).click();
  await phone.getByRole('heading', { name: 'Review before applying' }).waitFor({ state: 'hidden' });
  assert.deepEqual(await readCapture(), restored);
  await host.getByRole('button', { name: 'Disconnect' }).click();
  await phone.getByText('The session has ended. Pair again when you’re ready.').waitFor();
  process.stdout.write('Chrome companion UI passed: join, approve, insert, edit/confirm/cancel Study capture, timer, undo, and revoke.\n');
} finally {
  await browser.close();
}
