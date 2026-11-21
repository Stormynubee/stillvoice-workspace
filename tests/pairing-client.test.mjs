import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandMatchesDocument, companionUrl } from '../src/connect/protocol.mjs';

test('client rejects an old editing target even if the relay has not seen the new caret', () => {
  const selected = { documentId: 'note', revision: 4, selectionStart: 2, selectionEnd: 4 };
  const request = { action: 'insert', documentId: 'note', baseRevision: 4, selectionStart: 2, selectionEnd: 4 };
  assert.equal(commandMatchesDocument(request, selected), true);
  assert.equal(commandMatchesDocument(request, { ...selected, selectionStart: 3 }), false);
  assert.equal(commandMatchesDocument(request, { ...selected, revision: 5 }), false);
  assert.equal(commandMatchesDocument({ action: 'focus' }, null), true);
});

test('QR link keeps the invitation out of the URL sent to the server', () => {
  const url = new URL(companionUrl('http://192.168.1.20:4173', 'pending-secret'));
  assert.equal(url.pathname, '/phone');
  assert.equal(url.search, '');
  assert.equal(url.hash, '#pair=pending-secret');
});
