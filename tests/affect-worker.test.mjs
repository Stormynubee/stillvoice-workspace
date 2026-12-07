import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAffectWorker } from '../desktop/affect-worker-client.mjs'
import { createAffectService, validateFace, validateRppg, validateVoice } from '../desktop/affect.mjs'

test('the affect worker keeps the newest pulse frame and rejects a second voice clip', async () => {
  const sent = []
  const client = createAffectWorker({
    entry: 'affect-worker',
    args: ['models'],
    spawn() {
      const child = new EventEmitter()
      child.send = message => { sent.push(message) }
      child.kill = () => { child.killed = true }
      queueMicrotask(() => child.emit('spawn'))
      return child
    },
  })
  const first = client.submit({ type: 'rppg-step', rgb: 'a' }, 1000)
  assert.equal(sent.length, 1)
  const second = client.submit({ type: 'rppg-step', rgb: 'b' }, 1000)
  const third = client.submit({ type: 'rppg-step', rgb: 'c' }, 1000)
  assert.deepEqual(await second, { dropped: true })
  const child = sent.length
  client.submit({ type: 'voice-chunk', samples: new Float32Array(8) }, 1000).catch(() => {})
  await assert.rejects(client.submit({ type: 'voice-chunk', samples: new Float32Array(8) }, 1000), /already processing/)
  assert.equal(sent.length, child)
  const worker = client
  void worker
  const emitter = sent
  void emitter
  first.catch(() => {})
  third.catch(() => {})
  client.close()
})

test('missing affect packs abstain before a worker starts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-affect-'))
  let spawned = 0
  const service = createAffectService({
    resourceDir: directory,
    spawn() { spawned += 1; throw new Error('should not start') },
  })
  assert.deepEqual(service.status(), { rppg: false, fer: false, voice: false, vad: false })
  assert.deepEqual(await service.stepRppg(new Float32Array(36 * 36 * 3).buffer, 1 / 30), {
    unavailable: true, reason: 'The contactless pulse model is not installed.',
  })
  assert.equal(spawned, 0)
  assert.deepEqual(await service.reset(), { ready: true })
  assert.equal(spawned, 0, 'reset does not launch unused workers')
  assert.throws(() => service.stepRppg(new ArrayBuffer(8), 1 / 30), /Invalid pulse frame/)
  assert.throws(() => validateRppg(new ArrayBuffer(4), 1), /Invalid pulse frame/)
  assert.throws(() => validateFace(new ArrayBuffer(4)), /Invalid expression frame/)
  assert.throws(() => validateVoice(new ArrayBuffer(4)), /Invalid voice tone clip/)
  service.close()
})

test('reset coalesces for a camera worker and runs before queued frames', async () => {
  const sent = []
  const child = new EventEmitter()
  child.send = message => sent.push(message.type)
  child.kill = () => {}
  const worker = createAffectWorker({ entry: 'affect-worker', args: [], spawn: () => child })
  try {
    const inflight = worker.submit({ type: 'rppg-step' })
    const obsoleteReset = worker.submit({ type: 'reset', modality: 'rppg' })
    const reset = worker.submit({ type: 'reset', modality: 'rppg' })
    const pulse = worker.submit({ type: 'rppg-step' })
    const face = worker.submit({ type: 'fer-frame' })
    assert.deepEqual(await obsoleteReset, { dropped: true })
    for (let i = 0; i < 4; i += 1) child.emit('message', { ready: true })
    await Promise.all([inflight, reset, face, pulse])
    assert.deepEqual(sent, ['rppg-step', 'reset', 'fer-frame', 'rppg-step'])
  } finally {
    worker.close()
  }
})
