import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { launchMode } from '../desktop/launch-mode.mjs';
import { lanRelaunchArgs } from '../desktop/lan-mode.mjs';
import { superviseSysBridge } from '../desktop/sysbridge.mjs';

function bridge(code, options = {}) {
  return superviseSysBridge({
    executable: process.execPath, args: ['-e', code], timeoutMs: 2500,
    heartbeatMs: 0, spawn, ...options,
  });
}

const ready = 'console.log(JSON.stringify({v:1,event:"ready",data:{mode:"overlay"}}));';

test('only an explicit unambiguous overlay mode enables the sidecar', () => {
  assert.equal(launchMode([]), 'dev');
  assert.equal(launchMode(['--mode=dev']), 'dev');
  assert.equal(launchMode(['--mode=other']), 'dev');
  assert.equal(launchMode(['--mode=overlay', '--mode=dev']), 'dev');
  assert.equal(launchMode(['--lan', '--mode=overlay']), 'overlay');
});

test('LAN relaunch preserves overlay launch and demo account arguments', () => {
  const args = lanRelaunchArgs(['StillVoiceWorkspace.exe', '--mode=overlay', '--demo-sid=S-1-5-21-1', '--no-lan'], true);
  assert.deepEqual(args, ['--mode=overlay', '--demo-sid=S-1-5-21-1', '--lan']);
  assert.equal(launchMode(args), 'overlay');
});

test('bridge handles fragmented frames and correlates concurrent replies', async t => {
  const code = ready;
  const link = bridge(code + "(" + function respond() {
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { id, command } = JSON.parse(line);
      const data = command === 'list-apps' ? [{ id: 'notepad', name: 'Notepad' }] : null;
      const reply = JSON.stringify({ v: 1, id, ok: true, data });
      setTimeout(() => {
        process.stdout.write(reply.slice(0, 7));
        process.stdout.write(reply.slice(7) + '\n');
      }, command === 'ping' ? 30 : 0);
    });
  }.toString() + ")()");
  t.after(() => link.close());
  await link.ready;
  const [ping, apps] = await Promise.all([link.request('ping'), link.request('list-apps')]);
  assert.equal(ping, null);
  assert.deepEqual(apps, [{ id: 'notepad', name: 'Notepad' }]);
});

test('bad or oversized IPC fails closed and asks for fallback once', async t => {
  for (const code of ['console.log("not-json")', 'console.log("x".repeat(600000))',
    'console.log(JSON.stringify({v:1,event:"windows-changed",data:[{id:"bad"}]}))']) {
    let fallback = 0;
    const link = bridge(ready + code + ';process.stdin.resume();', { onFailure: () => fallback++ });
    t.after(() => link.close());
    await link.ready.catch(() => {});
    await link.closed;
    assert.equal(fallback, 1);
    await assert.rejects(link.request('ping'));
  }
});

test('unexpected child exit rejects pending calls and requests fallback once', async t => {
  const failures = [];
  const link = bridge(ready + 'process.stdin.once("data",()=>process.exit(5));',
    { onFailure: error => failures.push(error) });
  t.after(() => link.close());
  await link.ready;
  await assert.rejects(link.request('arm', { workspace: '100', dock: '101' }), /exited/);
  await link.closed;
  assert.equal(failures.length, 1);
});
