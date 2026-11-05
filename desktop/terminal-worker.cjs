const { createRequire } = require('node:module')
const { join } = require('node:path')

const MAX_QUEUE = 262144
const MAX_BLOCK = 16384
let pty, attached = false, ending = false, outputClosed = false, paused = false
let queued = '', credit = null, nextSequence = 1, exitStatus = null, timer

function leave(status = 0) {
  clearTimeout(timer)
  process.exit(status)
}

function stop() {
  if (ending) return
  ending = true
  clearTimeout(timer)
  timer = setTimeout(() => leave(), 900)
  if (pty && !exitStatus) {
    try { pty.kill() } catch { leave(1) }
  } else leave()
}

function send(event, callback) {
  if (!process.connected) {
    stop()
    return
  }
  process.send(event, error => {
    if (error) stop()
    else callback?.()
  })
}

function flush() {
  if (!attached || ending || credit !== null) return
  if (!queued) {
    if (exitStatus) {
      const outcome = exitStatus
      ending = true
      timer = setTimeout(() => leave(), 500)
      send({ type: 'exit', ...outcome }, () => leave())
    }
    return
  }
  let length = Math.min(MAX_BLOCK, queued.length)
  const last = queued.charCodeAt(length - 1)
  if (length < queued.length && last >= 0xd800 && last <= 0xdbff) length -= 1
  const data = queued.slice(0, length)
  queued = queued.slice(length)
  credit = nextSequence++
  timer = setTimeout(stop, 10000)
  send({ type: 'output', data, sequence: credit })
}

function onOutput(data) {
  if (ending || outputClosed) return
  if (queued.length + data.length > MAX_QUEUE) {
    outputClosed = true
    queued = ''
    try { pty.kill() } catch { stop() }
    return
  }
  queued += data
  if (!paused && queued.length >= 98304) {
    paused = true
    pty.pause()
  }
  flush()
}

function start(message) {
  const addonRoot = process.argv[2]
  const requireAddon = addonRoot ? createRequire(join(addonRoot, 'terminal-native.cjs')) : require
  const addon = requireAddon('node-pty')
  const env = { ...process.env, TERM: 'xterm-256color' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.NODE_OPTIONS
  pty = addon.spawn(message.executable, message.args, {
    cwd: message.cwd, cols: message.cols, rows: message.rows, name: 'xterm-256color', env,
  })
  pty.onData(onOutput)
  pty.onExit(({ exitCode }) => {
    if (ending) return leave()
    exitStatus = { exitCode, overflow: outputClosed }
    flush()
  })
  send({ type: 'ready' })
}

process.on('disconnect', stop)
process.on('message', message => {
  if (ending) return
  try {
    switch (message.type) {
      case 'start': if (!pty) start(message); break
      case 'attach': attached = true; flush(); break
      case 'write': if (!exitStatus) pty.write(message.data); break
      case 'resize': if (!exitStatus) pty.resize(message.cols, message.rows); break
      case 'ack':
        if (credit === message.sequence) {
          clearTimeout(timer)
          credit = null
          if (paused && !exitStatus && !outputClosed && queued.length < 32768) {
            paused = false
            pty.resume()
          }
          flush()
        }
        break
      case 'close': stop(); break
    }
  } catch {
    send({ type: 'error' }, stop)
  }
})
