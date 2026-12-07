import { useEffect, useRef, useState } from 'react'
import { Terminal as Emulator } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

const theme = {
  background: '#292721', foreground: '#f9f0df', cursor: '#e2cc9c', selectionBackground: '#665840',
  black: '#1b1814', red: '#ef9f95', green: '#b1ce9e', yellow: '#e7c888',
  blue: '#abd0eb', magenta: '#dcc1e1', cyan: '#a1dad4', white: '#f4ead9',
}

export function useTerminalSession({ host, returnButton, screenReader, scrollback, stagePaste }) {
  const api = globalThis.stillvoiceDesktop
  const runtime = useRef(null)
  const settings = useRef(null)
  settings.current = { screenReader, scrollback, stagePaste }
  const [available, setAvailable] = useState(false)
  const [session, setSession] = useState(null)
  const [opening, setOpening] = useState(false)
  const [status, setStatus] = useState('')

  function dispose(run) {
    if (runtime.current === run) runtime.current = null
    run.observer?.disconnect()
    run.host.removeEventListener('paste', run.onPaste, true)
    run.emulator.dispose()
  }

  useEffect(() => {
    let mounted = true
    api?.terminalAvailable?.().then(value => { if (mounted) setAvailable(value) }).catch(() => {})
    const unsubscribe = api?.onTerminalEvent?.(message => {
      const run = runtime.current
      if (!run?.id || message.id !== run.id) return
      if (message.type === 'output') {
        run.emulator.write(message.data, () => {
          if (runtime.current === run && run.id === message.id) {
            void api.terminalAck(run.id, message.sequence).catch(() => {})
          }
        })
      } else if (message.type === 'exit') {
        run.id = null
        run.emulator.options.disableStdin = true
        setSession(null)
        setStatus(message.error || (message.exitCode === null
          ? 'Shell closed.' : 'Shell exited with code ' + message.exitCode + '.'))
      }
    })
    return () => {
      mounted = false
      unsubscribe?.()
      const run = runtime.current
      if (!run) return
      const { id } = run
      dispose(run)
      if (id) void api.terminalClose(id).catch(() => {})
    }
  }, [api])

  useEffect(() => {
    const emulator = runtime.current?.emulator
    if (emulator) emulator.options.screenReaderMode = screenReader
  }, [screenReader])

  useEffect(() => {
    const emulator = runtime.current?.emulator
    if (emulator) emulator.options.scrollback = scrollback
  }, [scrollback])

  function fit(run) {
    if (!run.host.clientWidth || !run.host.clientHeight) return
    const possible = run.fit.proposeDimensions()
    if (!possible) return
    const cols = Math.max(2, Math.min(500, possible.cols))
    const rows = Math.max(2, Math.min(250, possible.rows))
    if (cols !== run.emulator.cols || rows !== run.emulator.rows) {
      run.emulator.resize(cols, rows)
      if (run.id) void api.terminalResize(run.id, cols, rows).catch(() => {})
    }
  }

  async function write(data) {
    const id = runtime.current?.id
    if (!id) return false
    try {
      await api.terminalWrite(id, data)
      return true
    } catch {
      if (runtime.current?.id === id) setStatus('Input paused. Focus the terminal or reopen the session.')
      return false
    }
  }

  async function start(pickFolder) {
    if (!available || !host.current || opening || session || runtime.current?.opening) return
    if (runtime.current) dispose(runtime.current)
    const element = host.current
    const emulator = new Emulator({
      theme, fontFamily: '"Cascadia Mono", Consolas, Menlo, monospace', fontSize: 14,
      cursorStyle: 'block', cursorBlink: false,
      screenReaderMode: settings.current.screenReader, scrollback: settings.current.scrollback,
      linkHandler: { activate: () => {}, allowNonHttpProtocols: false },
    })
    const fitAddon = new FitAddon()
    const run = { host: element, emulator, fit: fitAddon, id: null, opening: true }
    runtime.current = run
    setOpening(true)
    setStatus(pickFolder ? 'Choose a folder for the local shell.' : 'Opening your local shell…')
    try {
      emulator.loadAddon(fitAddon)
      emulator.open(element)
      emulator.textarea?.setAttribute('aria-label', 'Terminal input')
      emulator.parser.registerOscHandler(52, () => true)
      emulator.attachCustomKeyEventHandler(event => {
        if (event.key !== 'F6') return true
        if (event.type === 'keydown') returnButton.current?.focus()
        return false
      })
      emulator.onData(data => {
        if (run.id && runtime.current === run) void write(data)
      })
      run.onPaste = event => {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (!/[\r\n]/.test(text)) return
        event.preventDefault()
        event.stopImmediatePropagation()
        settings.current.stagePaste(text)
      }
      element.addEventListener('paste', run.onPaste, true)
      fit(run)
      const active = await api.terminalOpen({ cols: emulator.cols, rows: emulator.rows, pickFolder })
      if (runtime.current !== run) {
        if (active) void api.terminalClose(active.id).catch(() => {})
        return
      }
      if (!active) {
        dispose(run)
        setStatus('Terminal folder selection cancelled.')
        return
      }
      run.id = active.id
      await api.terminalAttach(active.id)
      if (runtime.current !== run) return
      run.observer = new ResizeObserver(() => fit(run))
      run.observer.observe(element)
      if (run.id) {
        setSession(active)
        setStatus('Local shell ready.')
        emulator.focus()
      }
    } catch (error) {
      if (runtime.current === run) {
        if (run.id) void api.terminalClose(run.id).catch(() => {})
        dispose(run)
        const reason = String(error?.message)
        setStatus(reason.includes('standard user') ? 'Open StillVoice as a standard user to use Terminal.'
          : reason.includes('local folder') ? 'Choose an existing local folder to start Terminal.'
            : 'The integrated shell could not start. Try the system terminal.')
      }
    } finally {
      run.opening = false
      setOpening(false)
    }
  }

  async function close() {
    const run = runtime.current
    if (!run) return
    const { id } = run
    setOpening(true)
    dispose(run)
    setSession(null)
    try {
      if (id) await api.terminalClose(id)
      setStatus('Local shell closed.')
    } catch {
      setStatus('The local shell is unavailable.')
    } finally {
      setOpening(false)
    }
  }

  async function openSystem() {
    try {
      await api.openSystemTerminal()
      setStatus('System terminal opened in your home folder.')
    } catch {
      setStatus('The system terminal could not open from this workspace.')
    }
  }

  return {
    hasDesktop: Boolean(api?.openSystemTerminal), available, opening, session, status,
    start, close, write, openSystem, focus: () => runtime.current?.emulator.focus(),
  }
}
