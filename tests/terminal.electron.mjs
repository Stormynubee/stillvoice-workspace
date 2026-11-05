import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { _electron } from 'playwright'

assert.equal(process.platform, 'win32', 'This smoke test exercises Windows ConPTY.')
const project = resolve(fileURLToPath(new URL('../', import.meta.url)))
const executable = process.argv[2]
const tempRoot = resolve(tmpdir())
const profile = await mkdtemp(join(tempRoot, 'stillvoice-pty-'))
assert.ok(resolve(profile).toLowerCase().startsWith((tempRoot + sep).toLowerCase()))
const folder = join(profile, 'Course work')
await mkdir(folder)
const roaming = join(profile, 'AppData', 'Roaming')
const local = join(profile, 'AppData', 'Local')
await Promise.all([mkdir(roaming, { recursive: true }), mkdir(local, { recursive: true })])
const port = '42918'
const exec = promisify(execFile)
let desktop

function exists(pid) {
  try { process.kill(pid, 0); return true } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

try {
  desktop = await _electron.launch({
    executablePath: executable ? resolve(executable) : undefined,
    args: [...(executable ? [] : [project]), '--mode=dev', '--user-data-dir=' + profile],
    cwd: project, timeout: 24_000,
    env: { ...process.env, APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: profile, STILLVOICE_LAN: '0', STILLVOICE_PORT: port },
  })
  const page = await desktop.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Skip check-in').click({ timeout: 15_000 })
  await button('Start').click()
  await button('All apps').click()
  await button('Terminal').click()
  await page.getByRole('heading', { name: 'Terminal', exact: true }).waitFor()

  // A second WebContents gets the same URL and API shape. It has no workspace authority.
  const blocked = await desktop.evaluate(async ({ BrowserWindow }, { url, preload }) => {
    const outsider = new BrowserWindow({ show: false, webPreferences: { preload, sandbox: true, contextIsolation: true } })
    try {
      await outsider.loadURL(url)
      return await outsider.webContents.executeJavaScript(
        'Promise.all([stillvoiceDesktop.terminalAvailable(), stillvoiceDesktop.terminalOpen({cols:80,rows:24}).then(()=>false,()=>true)])',
      )
    } finally {
      outsider.destroy()
    }
  }, { url: page.url(), preload: join(project, 'desktop', 'preload.cjs') })
  assert.deepEqual(blocked, [false, true])
  await desktop.evaluate(({ dialog }, cwd) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [cwd] })
  }, folder)
  await button('Start in folder').click()
  const status = page.getByRole('status').filter({ hasText: 'Local shell ready.' })
  try {
    await status.waitFor({ timeout: 20_000 })
  } catch (error) {
    throw new Error((await page.locator('.terminal-strip').textContent()).trim(), { cause: error })
  }
  await page.getByText(folder, { exact: true }).waitFor()
  const rows = page.locator('.terminal-viewport .xterm-rows')
  const input = page.getByRole('textbox', { name: 'Terminal input', exact: true })
  const waitLine = line => page.waitForFunction(expected =>
    Array.from(document.querySelectorAll('.terminal-viewport .xterm-rows > div')).some(row => row.textContent.trim() === expected), line)
  const type = async value => {
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
  }
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Terminal input')
  await type('Write-Output "STILLVOICE_CONPTY_READY"')
  await waitLine('STILLVOICE_CONPTY_READY')
  await type('Write-Output (Get-Location).Path')
  await waitLine(folder)
  await type('Write-Output ("TERMINAL_PID_" + $PID)')
  const pidHandle = await page.waitForFunction(() => {
    const match = Array.from(document.querySelectorAll('.terminal-viewport .xterm-rows > div'))
      .map(row => /^TERMINAL_PID_(\d+)$/.exec(row.textContent.trim())).find(Boolean)
    return match ? Number(match[1]) : null
  })
  const pid = await pidHandle.jsonValue()
  assert.ok(exists(pid))
  const parent = await desktop.evaluate(() => process.pid)
  assert.ok(Number.isSafeInteger(parent) && parent > 0)
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const lookup = 'Get-CimInstance Win32_Process -Filter "ParentProcessId=' + parent +
    '" | Where-Object { $_.CommandLine -like "*terminal-worker.cjs*" } | Select-Object -ExpandProperty ProcessId'
  const helperPid = Number((await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', lookup], {
    windowsHide: true, timeout: 8000,
  })).stdout.trim())
  assert.ok(Number.isSafeInteger(helperPid) && helperPid > 0 && exists(helperPid), 'the PTY runs in a separate helper')
  console.log('PASS native ConPTY starts a normal-user shell in the workspace-selected folder and echoes commands')

  const width = async prefix => {
    await type('Write-Output ("' + prefix + '" + $Host.UI.RawUI.WindowSize.Width)')
    const result = await page.waitForFunction(label => {
      const row = Array.from(document.querySelectorAll('.terminal-viewport .xterm-rows > div'))
        .map(node => node.textContent.trim()).find(text => text.startsWith(label) && /^\d+$/.test(text.slice(label.length)))
      return row ? Number(row.slice(label.length)) : null
    }, prefix)
    return result.jsonValue()
  }
  const originalWidth = await width('FIRST_WIDTH_')
  const previousPixels = await page.locator('.terminal-viewport').evaluate(node => node.clientWidth)
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow().setSize(760, 750))
  await page.waitForFunction(oldWidth => document.querySelector('.terminal-viewport').clientWidth < oldWidth, previousPixels)
  await page.waitForTimeout(500)
  const resizedWidth = await width('NEXT_WIDTH_')
  assert.ok(resizedWidth < originalWidth, 'PTY width should decrease from ' + originalWidth + ', got ' + resizedWidth)

  await type('Start-Sleep -Seconds 25')
  await page.waitForTimeout(550)
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(500)
  await type('Write-Output "TERMINAL_INTERRUPT_RETURNED"')
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.xterm-rows > div'))
    .some(row => row.textContent.trim() === 'TERMINAL_INTERRUPT_RETURNED'), undefined, { timeout: 8000 })
  await page.keyboard.press('F6')
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Return to workspace')
  console.log('PASS the native shell resizes, Ctrl+C interrupts a command, and F6 restores workspace focus')

  const draft = page.getByRole('textbox', { name: 'Review command text' })
  await button('Focus shell').click()
  await input.evaluate(element => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'Write-Output "STILLVOICE_REVIEW_ONE"\nWrite-Output "STILLVOICE_REVIEW_TWO"')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  assert.equal(await draft.inputValue(), 'Write-Output "STILLVOICE_REVIEW_ONE"\nWrite-Output "STILLVOICE_REVIEW_TWO"')
  assert.ok(!(await rows.textContent()).includes('STILLVOICE_REVIEW_ONE'))
  await button('Run command').click()
  await button('Run 2 reviewed lines').waitFor()
  assert.ok(!(await rows.textContent()).includes('STILLVOICE_REVIEW_ONE'))
  await button('Run 2 reviewed lines').click()
  await waitLine('STILLVOICE_REVIEW_ONE')
  await waitLine('STILLVOICE_REVIEW_TWO')
  console.log('PASS multiline paste stays in its draft until the separate review action')

  await draft.fill('Write-Output "STILLVOICE_学校_ପଢ଼ା"')
  await button('Run command').click()
  try {
    await waitLine('STILLVOICE_学校_ପଢ଼ା')
  } catch (error) {
    const output = await rows.locator('div').allTextContents()
    throw new Error('Unicode rehearsal output: ' + JSON.stringify(output.filter(line => line.includes('STILLVOICE_')).slice(-6)), { cause: error })
  }
  console.log('PASS the shell displays CJK and Indic text from a reviewed command')

  await button('Close session').click()
  await page.getByText('Local shell closed.', { exact: true }).waitFor()
  const end = Date.now() + 4000
  while ((exists(pid) || exists(helperPid)) && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(exists(pid), false, 'closing the Terminal must release the owned shell')
  assert.equal(exists(helperPid), false, 'closing the Terminal must release its native helper')
  await button('Return to workspace').click()
  await page.getByRole('region', { name: 'Study window', exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS another WebContents is refused and the shell and helper exit when Terminal closes')
} finally {
  if (desktop) await desktop.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
}
