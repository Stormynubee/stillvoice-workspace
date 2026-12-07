import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'
import { localize } from '../src/core/shell.mjs'

const project = resolve(fileURLToPath(new URL('../', import.meta.url)))
const profile = await mkdtemp(join(tmpdir(), 'stillvoice-affect-'))
let desktop
try {
  desktop = await _electron.launch({
    args: [project, '--mode=dev', '--user-data-dir=' + profile],
    cwd: project,
    env: { ...process.env, STILLVOICE_LAN: '0', STILLVOICE_PORT: '42916', STILLVOICE_SYSBRIDGE: join(profile, 'unused.exe') },
  })
  const page = await desktop.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.getByRole('button', { name: 'Skip check-in', exact: true }).click()
  await desktop.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.setSize(760, 660)
    window.webContents.setZoomFactor(1.25)
  })
  const openApp = async name => {
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('button', { name: 'All apps', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await openApp('Settings')
  await page.getByText('Larger text', { exact: true }).click()
  await page.locator('.desktop.large-text').waitFor()
  await openApp('Affect Check')
  const affect = page.locator('.affect-page')
  await affect.getByRole('heading', { name: 'Affect Check', exact: true }).waitFor()
  const disclosure = affect.locator('.affect-disclosure')
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'false')
  await disclosure.press('Space')
  await affect.getByRole('region', { name: 'Emotion signals', exact: true }).waitFor()

  for (const language of ['hi', 'or', 'en']) {
    const quick = page.locator('.quick-button')
    await quick.click()
    await page.locator('.quick-panel').getByRole('combobox', { name: /Language|भाषा|ଭାଷା/ }).selectOption(language)
    await quick.click()
    await affect.getByRole('heading', { name: localize(language, 'How you feel'), exact: true }).waitFor()
    await affect.getByRole('region', { name: localize(language, 'Face and voice result'), exact: true }).waitFor()
    assert.equal(await disclosure.textContent(), localize(language, 'Hide expression scores and signal details'))
    assert.equal(await affect.getByLabel(localize(language, 'Camera source'), { exact: true }).count(), 1)
    assert.equal(await affect.evaluate(element => element.scrollWidth <= element.clientWidth), true, `${language} has no horizontal overflow`)
  }

  const packs = await page.evaluate(() => window.stillvoiceDesktop.affectStatus())
  assert.equal(typeof packs.fer, 'boolean')
  assert.equal(typeof packs.voice, 'boolean')
  // Match a workspace that already has Voice tone enabled when the camera starts.
  if (packs.voice) {
    const prepared = await page.evaluate(() => window.stillvoiceDesktop.affectPrepare('voice'))
    assert.equal(prepared.ready, true, 'the installed speech runtime starts first')
  }
  if (packs.rppg) {
    const pulse = await page.evaluate(() =>
      window.stillvoiceDesktop.affectStepRppg(new Float32Array(36 * 36 * 3).buffer, 1 / 30))
    assert.ok(Number.isFinite(pulse.bvp), 'the installed pulse model runs with speech already loaded')
  }
  if (packs.fer) {
    const faceResult = await page.evaluate(() =>
      window.stillvoiceDesktop.affectInferFace(new Float32Array(3 * 224 * 224).buffer))
    assert.equal(faceResult.unavailable, undefined, 'the face model runs with speech already loaded')
    assert.equal(faceResult.probs?.length, 8)
  }
  if (packs.voice && packs.vad) {
    const silence = await page.evaluate(() => window.stillvoiceDesktop.affectInferVoice(new Float32Array(16_000).buffer))
    assert.equal(silence.hasSpeech, false, 'speech detection still works after the vision runtime starts')
  }
  assert.deepEqual(errors, [])
  console.log('Affect Check Windows Electron smoke passed at 760px and 125% zoom with larger text in English, Hindi, and Odia.')
  console.log('Desktop model files present:', packs)
} finally {
  await desktop?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
}
