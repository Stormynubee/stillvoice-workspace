import { execFile, fork, spawn } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const entry = fileURLToPath(new URL('./terminal-worker.cjs', import.meta.url))
const exec = promisify(execFile)
const systemRoot = process.env.SystemRoot || 'C:\\Windows'

async function executable(file) {
  if (!file || !isAbsolute(file)) return false
  try {
    await access(file, constants.X_OK)
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

async function localDirectory(path) {
  try {
    if (typeof path === 'string' && isAbsolute(path) && !path.startsWith('\\\\')) {
      const folder = await realpath(path)
      if (!folder.startsWith('\\\\') && (await stat(folder)).isDirectory()) return folder
    }
  } catch {
    // Report the same concise failure for an inaccessible or removed folder.
  }
  throw new Error('Choose an existing local folder to start Terminal.')
}

async function normalUser() {
  if (process.platform === 'win32') {
    const powershell = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const query = '[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
    const result = await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', query], {
      windowsHide: true, timeout: 8000, maxBuffer: 4096,
    })
    if (result.stdout.trim() === 'False') return
  } else if (typeof process.getuid === 'function' && process.getuid() !== 0) {
    return
  }
  throw new Error('Open StillVoice as a standard user to start Terminal.')
}

async function defaultShell() {
  if (process.platform === 'win32') {
    const powershell = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    if (await executable(powershell)) {
      return {
        executable: powershell,
        // The inbox PSReadLine drops combining marks received over ConPTY.
        args: ['-NoLogo', '-NoExit', '-Command', 'Remove-Module PSReadLine -ErrorAction SilentlyContinue'],
        shell: 'PowerShell',
      }
    }
    const cmd = join(systemRoot, 'System32', 'cmd.exe')
    if (await executable(cmd)) return { executable: cmd, args: [], shell: 'Command Prompt' }
  } else {
    for (const candidate of [process.env.SHELL, process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash', '/bin/sh']) {
      if (await executable(candidate)) return { executable: candidate, args: ['-l'], shell: basename(candidate) }
    }
  }
  throw new Error('No compatible local shell was found.')
}

export function createTerminalPlatform({ addonRoot, chooseFolder }) {
  const requireAddon = addonRoot ? createRequire(join(addonRoot, 'terminal-native.cjs')) : createRequire(import.meta.url)
  let standardUser
  function ensureNormal() {
    standardUser ??= normalUser()
    return standardUser
  }
  return {
    available() {
      try { return existsSync(requireAddon.resolve('node-pty')) } catch { return false }
    },
    async getLaunch(pickFolder) {
      await ensureNormal()
      const folder = pickFolder ? await chooseFolder() : homedir()
      if (!folder) return null
      return { ...await defaultShell(), cwd: await localDirectory(folder) }
    },
    spawnWorker() {
      return fork(entry, [addonRoot ?? ''], {
        execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
      })
    },
    async openSystem() {
      await ensureNormal()
      const cwd = await localDirectory(homedir())
      let file
      let args = []
      if (process.platform === 'win32') {
        file = join(systemRoot, 'System32', 'cmd.exe')
      } else if (process.platform === 'darwin') {
        file = '/usr/bin/open'
        args = ['-a', 'Terminal', cwd]
      } else {
        file = ['/usr/bin/xdg-terminal-exec', '/usr/bin/x-terminal-emulator', '/usr/bin/gnome-terminal', '/usr/bin/konsole'].find(existsSync)
      }
      if (!await executable(file)) throw new Error('A system terminal launcher could not be found.')
      return new Promise((resolve, reject) => {
        const child = spawn(file, args, { cwd, detached: true, stdio: 'ignore' })
        child.once('error', () => reject(new Error('The system terminal could not open.')))
        child.once('spawn', () => { child.unref(); resolve(true) })
      })
    },
  }
}
