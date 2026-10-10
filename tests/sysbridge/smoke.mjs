import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

const [executable, demoTestSid] = process.argv.slice(2);
assert.ok(executable, 'Pass the path to SysBridge.exe');

function session(args) {
  const child = spawn(executable, args, { windowsHide: true });
  const exit = once(child, 'exit');
  const messages = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let diagnostics = '';
  child.stderr.on('data', message => {
    diagnostics += message.toString();
    process.stderr.write(message);
  });
  return {
    child, exit,
    get diagnostics() { return diagnostics; },
    async read() {
      const signal = AbortSignal.timeout(8000);
      const result = await Promise.race([messages.next(), once(signal, 'abort').then(() => {
        throw new Error('Sidecar response timed out');
      })]);
      assert.equal(result.done, false, 'Sidecar unexpectedly closed IPC');
      return JSON.parse(result.value);
    },
    send(id, command, args) {
      child.stdin.write(JSON.stringify({ v: 1, id, command, args }) + '\n');
    },
  };
}

const bridge = session(['--probe']);
try {
  const ready = await bridge.read();
  assert.equal(ready.event, 'ready');
  assert.equal(ready.data.dpiAwareness, 'PerMonitorV2');
  bridge.send('probe', 'ping');
  assert.equal((await bridge.read()).ok, true);
  bridge.child.stdin.write('invalid-json\n');
  assert.equal((await bridge.read()).error, 'invalid-request');
  bridge.send('arm', 'arm', { workspace: '1', dock: '2' });
  const blocked = await bridge.read();
  assert.equal(blocked.id, 'arm');
  assert.equal(blocked.error, 'overlay-disabled');
  bridge.send('switch', 'disconnect');
  assert.equal((await bridge.read()).error, 'overlay-disabled');
  bridge.send('catalog', 'list-apps');
  const catalog = await bridge.read();
  assert.equal(catalog.ok, true);
  assert.ok(catalog.data.some(app => app.id === 'notepad'));
  assert.ok(catalog.data.every(app => typeof app.name === 'string' && !('path' in app)));
  bridge.send('windows', 'list-windows');
  assert.ok(Array.isArray((await bridge.read()).data));
  bridge.child.stdin.end();
  assert.deepEqual(await bridge.exit, [0, null]);
} finally {
  bridge.child.kill();
}

const guard = session(['--watchdog-probe']);
try {
  assert.equal((await guard.read()).event, 'ready');
  guard.send('renew', 'ping');
  assert.equal((await guard.read()).ok, true);
  assert.equal((await guard.read()).event, 'lease-expired');
  assert.deepEqual(await guard.exit, [0, null]);
} finally {
  guard.child.kill();
}

const lost = session(['--watchdog-probe']);
try {
  assert.equal((await lost.read()).event, 'ready');
  lost.child.stdin.end();
  assert.equal((await lost.read()).event, 'owner-closed');
  assert.deepEqual(await lost.exit, [0, null]);
} finally {
  lost.child.kill();
}

const invalid = session(['--overlay', '--demo-sid', 'invalid', '--owner-pid', '' + process.pid]);
assert.deepEqual(await invalid.exit, [2, null]);
console.log('PASS real sidecar protocol, probe isolation, watchdog lease and pipe loss, and invalid demo identity');

if (demoTestSid) {
  // Start the real message loop with this test process as owner. Invalid handles stop before arming.
  const unarmed = session(['--overlay', '--demo-sid', demoTestSid, '--owner-pid', '' + process.pid]);
  try {
    assert.deepEqual((await unarmed.read()).data, { mode: 'overlay' });
    unarmed.send('arm', 'arm', { workspace: '0', dock: '0' });
    assert.equal((await unarmed.read()).error, 'arm-failed');
    unarmed.send('switch', 'disconnect');
    assert.equal((await unarmed.read()).error, 'overlay-disabled');
    unarmed.send('state', 'telemetry-status');
    assert.equal((await unarmed.read()).data.connected, false);
    unarmed.send('recover', 'recover');
    assert.equal((await unarmed.read()).ok, true);
    unarmed.child.stdin.end();
    assert.deepEqual(await unarmed.exit, [0, null]);
    assert.match(unarmed.diagnostics, /Requested dock \(px\):.+monitor bounds \(px\):/);
    console.log('PASS real Win32 message loop and session subscription; invalid windows cannot arm or disconnect');
  } finally {
    unarmed.child.kill();
  }
}
