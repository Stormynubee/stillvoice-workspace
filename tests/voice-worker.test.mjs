import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createVoiceWorker } from '../desktop/voice-worker-client.mjs';

test('a local audio worker accepts one request and cancellation releases its owner', async () => {
  const children = [];
  const client = createVoiceWorker({
    entry: 'fake-worker',
    args: ['local-pack'],
    spawn(entry, args) {
      assert.equal(entry, 'fake-worker');
      assert.deepEqual(args, ['local-pack']);
      const child = new EventEmitter();
      child.send = message => { child.message = message; };
      child.kill = () => { child.killed = true; };
      children.push(child);
      return child;
    },
  });
  const first = client.request({ type: 'prepare' }, 1000);
  assert.deepEqual(children[0].message, { type: 'prepare' });
  await assert.rejects(client.request({ type: 'prepare' }, 1000), /already processing/);
  children[0].emit('message', { ready: true });
  assert.deepEqual(await first, { ready: true });
  assert.equal(client.running(), true);
  const cancelled = client.request({ type: 'listen' }, 1000);
  client.close();
  await assert.rejects(cancelled, /interrupted/);
  assert.equal(children[0].killed, true);
  assert.equal(client.running(), false);
});
