import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { createTerminalBroker } from '../desktop/terminal.mjs'
import { prepareTerminalDraft } from '../src/core/terminal-draft.mjs'

function harness() {
  const workers = []
  const events = []
  const owner = {}
  let closed = 0
  const broker = createTerminalBroker({
    async getLaunch(pickFolder) {
      return { executable: 'shell', args: [], cwd: pickFolder ? '/picked' : '/home', shell: 'Shell' }
    },
    spawnWorker() {
      const worker = new EventEmitter()
      worker.sent = []
      worker.send = message => {
        worker.sent.push(message)
        if (message.type === 'start') queueMicrotask(() => worker.emit('message', { type: 'ready' }))
        if (message.type === 'close') queueMicrotask(() => { closed += 1; worker.emit('exit', 0) })
      }
      worker.kill = () => { closed += 1; worker.emit('exit', 1) }
      workers.push(worker)
      return worker
    },
    deliver(receiver, message) { events.push({ receiver, ...message }) },
  })
  return { broker, workers, owner, events, closed: () => closed }
}

test('terminal sessions bind one workspace owner to a native folder, input and size', async () => {
  const { broker, owner, workers, closed } = harness()
  const session = await broker.open(owner, { cols: 80, rows: 24, pickFolder: true })
  assert.equal(session.cwd, '/picked')
  assert.equal(session.shell, 'Shell')
  assert.deepEqual(workers[0].sent, [{ type: 'start', executable: 'shell', args: [], cwd: '/picked', cols: 80, rows: 24 }])
  await assert.rejects(broker.open(owner, { cols: 80, rows: 24 }), /already/)
  assert.throws(() => broker.ready({}, session.id), /session/)
  broker.ready(owner, session.id)
  assert.throws(() => broker.write({}, session.id, 'hello'), /session/)
  assert.throws(() => broker.write(owner, session.id, 'a'.repeat(20000)), /size/)
  assert.throws(() => broker.resize(owner, session.id, 1e8, 1), /dimensions/)
  broker.write(owner, session.id, 'echo hello\r')
  broker.resize(owner, session.id, 100, 30)
  assert.deepEqual(workers[0].sent.slice(-2), [{ type: 'write', data: 'echo hello\r' }, { type: 'resize', cols: 100, rows: 30 }])
  await broker.closeOwner(owner)
  assert.equal(closed(), 1)
  assert.throws(() => broker.write(owner, session.id, 'late'), /session/)
})

test('output credits accept one acknowledgement from the owning renderer', async () => {
  const { broker, owner, workers, events } = harness()
  const { id } = await broker.open(owner, { cols: 80, rows: 24 })
  broker.ready(owner, id)
  workers[0].emit('message', { type: 'output', data: 'terminal output', sequence: 1 })
  assert.deepEqual(events, [{ receiver: owner, id, type: 'output', data: 'terminal output', sequence: 1 }])
  assert.throws(() => broker.ack({}, id, 1), /session/)
  assert.equal(broker.ack(owner, id, 2), false)
  assert.equal(broker.ack(owner, id, 1), true)
  assert.deepEqual(workers[0].sent.at(-1), { type: 'ack', sequence: 1 })
  assert.equal(broker.ack(owner, id, 1), false)
  workers[0].emit('message', { type: 'exit', exitCode: 0 })
  workers[0].emit('exit', 0)
  assert.deepEqual(events.at(-1), { receiver: owner, id, type: 'exit', exitCode: 0 })
  assert.equal(await broker.close(owner, id), false)
})

test('closing during native folder selection prevents the helper from starting', async () => {
  let select
  const broker = createTerminalBroker({
    getLaunch: () => new Promise(resolve => { select = resolve }),
    spawnWorker: () => assert.fail('the closed workspace cannot launch a shell'),
  })
  const owner = {}
  const pending = broker.open(owner, { cols: 80, rows: 24, pickFolder: true })
  await broker.closeOwner(owner)
  select({ executable: 'shell', args: [], cwd: '/picked', shell: 'Shell' })
  assert.equal(await pending, null)
})

test('a command draft is reviewed as text with an explicit multiline state', () => {
  assert.deepEqual(prepareTerminalDraft('echo   hello '), { data: 'echo   hello \r', lines: 1 })
  assert.deepEqual(prepareTerminalDraft('echo first\r\necho second\n'), { data: 'echo first\recho second\r', lines: 2 })
  assert.equal(prepareTerminalDraft('  '), null)
  assert.equal(prepareTerminalDraft('echo \u001b[2J'), null)
  assert.equal(prepareTerminalDraft('x'.repeat(20000)), null)
})
