import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { connectCompanionBridge } from '../desktop/pc-bridge.mjs';
import { routeAction, validateAction } from '../src/core/pc-actions.mjs';

const fake = fileURLToPath(new URL('./sysbridge-fake.mjs', import.meta.url));

function bridge(timeoutMs = 1000) {
  return connectCompanionBridge({ executable: process.execPath, args: [fake], timeoutMs });
}

test('a fake SysBridge negotiates versions and keeps telemetry fixed', async () => {
  const client = bridge();
  try {
    const ping = await client.request('ping');
    assert.equal(ping.v, 1);
    assert.equal(ping.ok, true);
    const status = await client.request('telemetry-status');
    assert.deepEqual(status.data, { connected: false, state: 'device-contract-required' });
    await assert.rejects(client.request('ping', null, 2), { message: 'invalid-request' });
  } finally { client.close(); }
});

test('new commands, a stale handle, a timeout, and a huge frame are refused or bounded', async () => {
  const client = bridge();
  try {
    await client.request('list-windows');
    const moved = await client.request('window-op', { hwnd: 'window-1', op: 'minimize' }, 2);
    assert.equal(moved.v, 2);
    await assert.rejects(client.request('window-op', { hwnd: 'window-9', op: 'minimize' }, 2), { message: 'stale-hwnd' });
    await assert.rejects(client.request('window-op', { hwnd: 'window-1', op: 'minimize', extra: true }, 2), { message: 'invalid-request' });
    await assert.rejects(client.request('sleep', {}, 2, 80), /timed out/);
    await assert.rejects(client.request('window-op', { hwnd: 'window-1', op: 'minimize', blob: 'x'.repeat(600_000) }, 2), /too large/);
  } finally { client.close(); }
});

test('missing SysBridge still allows settings, folders, and https', () => {
  assert.equal(routeAction(validateAction('open-settings', { name: 'sound' }), { bridge: false }).via, 'electron');
  assert.equal(routeAction(validateAction('open-folder', { name: 'downloads' }), { bridge: false }).via, 'electron');
  assert.equal(routeAction(validateAction('volume', { op: 'down' }), { bridge: false }).error, 'PC control needs SysBridge (npm run make)');
});
