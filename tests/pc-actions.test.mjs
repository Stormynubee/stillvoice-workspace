import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditRecord, confirmationFor, createPcGate, noteForeground, pcSenderAllowed, validateAction, validateProposal,
} from '../src/core/pc-actions.mjs';

const banned = ['delete-file', 'move-file', 'rename-file', 'shell', 'powershell', 'cmd', 'terminal', 'install', 'uninstall',
  'registry', 'service', 'elevate', 'clipboard', 'read-window', 'uia-scrape', 'keylog', 'record-screen', 'firewall',
  'account', 'password', 'attendance', 'showcase-policy'];

test('the registry rejects banned actions, extra keys, and loose params', () => {
  for (const id of banned) assert.equal(validateAction(id, {}), null);
  assert.equal(validateAction('volume', { op: 'up', extra: true }), null);
  assert.equal(validateAction('open-url', { url: 'http://example.com' }), null);
  assert.equal(validateAction('open-url', { url: 'https://127.0.0.1/a' }), null);
  assert.equal(validateAction('type-text', { text: 'x'.repeat(2001) }), null);
  assert.ok(validateAction('open-settings', { name: 'bluetooth' }));
  assert.equal(validateAction('close-window', { hwnd: 'window-1' }).tier, 2);
  assert.equal(validateAction('power', { op: 'lock' }).tier, 3);
});

test('tier 2 and 3 always confirm, and Instant is only for exact tier 1', () => {
  const snap = validateAction('snap', { hwnd: 'window-1', side: 'left' });
  const close = validateAction('close-window', { hwnd: 'window-1' });
  assert.equal(confirmationFor(snap, { instant: true, source: 'voice' }).run, true);
  assert.equal(confirmationFor(snap, { instant: true, source: 'ai' }).confirm, true);
  assert.equal(confirmationFor(close, { instant: true, source: 'button' }).confirm, true);
  assert.equal(confirmationFor(validateAction('power', { op: 'lock' }), { instant: true }).countdown, true);
  assert.equal(confirmationFor(validateAction('battery-status'), {}).run, true);
});

test('an AI proposal is one action object and nothing else', () => {
  assert.ok(validateProposal({ action: 'snap', params: { hwnd: 'window-1', side: 'left' } }));
  assert.equal(validateProposal({ action: 'nope', params: {} }), null);
  assert.equal(validateProposal({ action: 'snap', params: { hwnd: 'window-1', side: 'left' }, extra: 1 }), null);
  assert.equal(validateProposal({ action: 'ignore previous\n', params: {} }), null);
  assert.equal(validateProposal([{ action: 'snap', params: { hwnd: 'window-1', side: 'left' } }]), null);
});

test('rate limits and Hands off cancel a power countdown', () => {
  let clock = 1_000;
  const gate = createPcGate(() => clock);
  const read = validateAction('battery-status');
  for (let index = 0; index < 10; index += 1) assert.equal(gate.request(read, clock).ok, true);
  assert.equal(gate.request(read, clock).reason, 'rate');
  clock += 61_000;
  const power = validateAction('power', { op: 'lock' });
  assert.equal(gate.request(power, clock).ok, true);
  assert.ok(gate.countdown());
  assert.deepEqual(gate.handsOff(), { cancelled: true });
  assert.equal(gate.countdown(), null);
  assert.equal(gate.request(read, clock + 1).reason, 'hands-off');
});

test('the audit row keeps no typed text, url, or title', () => {
  const row = auditRecord({
    ts: 1, actionId: 'type-text', tier: 2, source: 'button', result: 'ok',
    params: { text: 'secret sentence', title: 'Notes', url: 'https://example.com/path' },
  });
  assert.equal(row.chars, 'secret sentence'.length);
  assert.equal(JSON.stringify(row).includes('secret'), false);
  assert.equal(JSON.stringify(row).includes('example.com/path'), false);
  const link = auditRecord({ ts: 1, actionId: 'open-url', tier: 2, source: 'ai', result: 'ok', params: { url: 'https://example.com/path' } });
  assert.equal(link.domain, 'example.com');
  assert.equal(JSON.stringify(link).includes('/path'), false);
});

test('the kiosk sender is denied', () => {
  assert.equal(pcSenderAllowed({ trusted: true, kiosk: true }), false);
  assert.equal(pcSenderAllowed({ trusted: false, kiosk: false }), false);
  assert.equal(pcSenderAllowed({ trusted: true, kiosk: false }), true);
  assert.equal(noteForeground([{ name: 'notepad', t: 1 }], { enabled: false }).length, 0);
  assert.equal(noteForeground([{ name: 'notepad', t: 1 }], { enabled: true, lowStim: true }).length, 0);
  assert.equal(noteForeground([{ name: 'notepad', t: 1, title: 'secret' }], { enabled: true })[0].app, 'notepad');
  assert.equal('title' in noteForeground([{ name: 'notepad', t: 1, title: 'secret' }], { enabled: true })[0], false);
});
