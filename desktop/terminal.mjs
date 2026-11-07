import { randomUUID } from 'node:crypto'

const MAX_INPUT_BYTES = 16384
const MAX_OUTPUT_CHARS = 16384
const START_TIMEOUT = 8000
const STOP_TIMEOUT = 1800

function dimensions(cols, rows) {
  if (!Number.isInteger(cols) || cols < 2 || cols > 500 || !Number.isInteger(rows) || rows < 2 || rows > 250) {
    throw new Error('Invalid terminal dimensions.')
  }
  return { cols, rows }
}

export function createTerminalBroker({ getLaunch, spawnWorker, deliver }) {
  let current

  function publish(session, event) {
    if (!session.attached) return
    try { deliver(session.owner, { ...event, id: session.id }) } catch { /* The renderer has already closed. */ }
  }

  function complete(session) {
    clearTimeout(session.startTimer)
    clearTimeout(session.stopTimer)
    session.resolveStart?.(false)
    session.resolveClosed()
    if (current === session) current = undefined
  }

  function requestClose(session, tellChild = true) {
    if (session.closing) return session.closed
    session.closing = true
    clearTimeout(session.startTimer)
    session.resolveStart?.(false)
    if (!session.child) {
      complete(session)
      return session.closed
    }
    session.stopTimer = setTimeout(() => {
      session.stopTimer = setTimeout(() => complete(session), 500)
      try { session.child.kill() } catch { complete(session) }
    }, STOP_TIMEOUT)
    if (tellChild) {
      try { session.child.send({ type: 'close' }) } catch { /* The exit handler or timeout finishes closing. */ }
    }
    return session.closed
  }

  function fail(session, message) {
    if (session.closing) return
    session.rejectStart?.(new Error(message))
    publish(session, { type: 'exit', exitCode: null, error: message })
    requestClose(session)
  }

  function receive(session, message) {
    if (current !== session || session.closing) return
    if (message?.type === 'ready' && !session.started) {
      session.started = true
      clearTimeout(session.startTimer)
      session.resolveStart(true)
    } else if (message?.type === 'output' && session.attached && session.pendingSequence === null
        && message.sequence === session.nextSequence && typeof message.data === 'string'
        && message.data.length > 0 && message.data.length <= MAX_OUTPUT_CHARS) {
      session.pendingSequence = message.sequence
      session.nextSequence += 1
      publish(session, { type: 'output', sequence: message.sequence, data: message.data })
    } else if (message?.type === 'exit' && session.started) {
      publish(session, {
        type: 'exit', exitCode: Number.isInteger(message.exitCode) ? message.exitCode : null,
        ...(message.overflow ? { error: 'The terminal closed because its output buffer filled.' } : {}),
      })
      requestClose(session, false)
    } else {
      fail(session, 'The terminal helper stopped responding.')
    }
  }

  function check(owner, id) {
    if (!current || current.owner !== owner || current.id !== id || !current.started || current.closing) {
      throw new Error('The terminal session is unavailable in this workspace.')
    }
    return current
  }

  function send(session, message) {
    try {
      session.child.send(message, error => {
        if (error && current === session) fail(session, 'The terminal helper stopped responding.')
      })
    } catch {
      fail(session, 'The terminal helper stopped responding.')
    }
  }

  return {
    async open(owner, options) {
      if (current) throw new Error('This workspace already has a terminal session.')
      const size = dimensions(options?.cols, options?.rows)
      const session = { owner, id: randomUUID(), nextSequence: 1, pendingSequence: null }
      session.closed = new Promise(resolve => { session.resolveClosed = resolve })
      current = session
      try {
        const launch = await getLaunch(options.pickFolder === true)
        if (current !== session) return null
        if (!launch) {
          complete(session)
          return null
        }
        const child = session.child = spawnWorker()
        child.on('message', message => receive(session, message))
        child.on('error', () => fail(session, 'The local shell could not be started.'))
        child.once('exit', () => {
          if (!session.closing) {
            session.rejectStart?.(new Error('The local shell could not be started.'))
            publish(session, { type: 'exit', exitCode: null, error: 'The terminal helper exited.' })
          }
          complete(session)
        })
        const started = await new Promise((resolve, reject) => {
          session.resolveStart = resolve
          session.rejectStart = reject
          session.startTimer = setTimeout(() => fail(session, 'The local shell took too long to start.'), START_TIMEOUT)
          send(session, { type: 'start', executable: launch.executable, args: launch.args, cwd: launch.cwd, ...size })
        })
        if (!started || current !== session || session.closing) return null
        return { id: session.id, cwd: launch.cwd, shell: launch.shell }
      } catch (error) {
        if (current === session) await requestClose(session)
        throw error
      }
    },
    ready(owner, id) {
      const session = check(owner, id)
      if (!session.attached) {
        session.attached = true
        send(session, { type: 'attach' })
      }
    },
    write(owner, id, data) {
      const session = check(owner, id)
      if (typeof data !== 'string' || data.length === 0 || Buffer.byteLength(data) > MAX_INPUT_BYTES) {
        throw new Error('Invalid terminal input size.')
      }
      if (!session.attached) throw new Error('Wait for the terminal session to be ready.')
      send(session, { type: 'write', data })
    },
    resize(owner, id, cols, rows) {
      send(check(owner, id), { type: 'resize', ...dimensions(cols, rows) })
    },
    ack(owner, id, sequence) {
      const session = check(owner, id)
      if (session.pendingSequence !== sequence || !Number.isSafeInteger(sequence)) return false
      session.pendingSequence = null
      send(session, { type: 'ack', sequence })
      return true
    },
    async close(owner, id) {
      if (!current || current.owner !== owner || current.id !== id) return false
      await requestClose(current)
      return true
    },
    closeOwner(owner) {
      if (current && (!owner || current.owner === owner)) {
        if (!current.closing) publish(current, { type: 'exit', exitCode: null })
        return requestClose(current)
      }
    },
  }
}
