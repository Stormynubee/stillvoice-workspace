import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('dist')
const origin = 'https://stillvoice-visual.test'
const fixtureDetector = `
export const FilesetResolver = { forVisionTasks: async () => ({}) };
class Fixture {
  close() {}
  detectForVideo(video, time) {
    const delay = window.visualTestLatency || 0;
    if (delay) {
      const end = performance.now() + delay;
      while (performance.now() < end) {}
    }
    const dialog = document.querySelector('dialog.visual-calibration[open]');
    const dot = dialog?.querySelector('[data-calibration-point]');
    const target = window.visualTestPoint;
    const drift = window.visualTestDrift && dialog?.querySelector('h2')?.textContent === 'Check gaze alignment' ? .27 : 0;
    const phase = dialog?.querySelector('[role=status]')?.textContent ?? '';
    const dotNumber = Number(phase.match(/Dot (\\d+) of/)?.[1] ?? 0);
    const bad = window.visualTestBadChecks && dotNumber >= 10 ? .35 : 0;
    const x = dot ? parseFloat(dot.style.left) / 100 + drift + bad : target.x;
    const y = dot ? parseFloat(dot.style.top) / 100 : target.y;
    if (window.visualTestPhase !== phase) {
      window.visualTestPhase = phase;
      window.visualTestSince = time;
    }
    const elapsed = time - window.visualTestSince;
    const natural = phase.startsWith('Look ahead') && ((elapsed >= 800 && elapsed < 875) || (elapsed >= 1730 && elapsed < 1810));
    const held = phase.startsWith('Gently close') && ((elapsed >= 640 && elapsed < 1090) || (elapsed >= 1700 && elapsed < 2160));
    const blink = natural || held || time < window.visualTestClosedUntil;
    const eyeY = .42 + (y - .5) * .32 * .12 * video.videoWidth / video.videoHeight;
    const eyeX = (x - .5) * .45 * .12;
    const points = Array.from({ length: 478 }, () => ({ x: .5, y: .45, z: 0 }));
    for (const [id, px, py] of [
      [33,.31,.42],[133,.43,.42],[362,.57,.42],[263,.69,.42],
      [468,.37 + eyeX,eyeY],[473,.63 + eyeX,eyeY],[234,.22,.48],[454,.78,.48],
      [10,.5,.25],[152,.5,.75],[1,.5,.5],
    ]) points[id] = { x: px, y: py, z: 0 };
    if (window.visualTestDropIris) {
      points[468] = { x: 0, y: 0, z: 0 };
      points[473] = { x: 0, y: 0, z: 0 };
    }
    const rest = window.visualTestRest ?? { left: .50, right: .53 };
    const closed = window.visualTestClosed ?? { left: .91, right: .86 };
    return { faceLandmarks: [points], faceBlendshapes: [{ categories: window.visualTestDropEyes ? [] : [
      { categoryName: 'eyeBlinkLeft', score: blink ? closed.left : rest.left },
      { categoryName: 'eyeBlinkRight', score: blink ? closed.right : rest.right },
    ] }] };
  }
}
export const FaceLandmarker = {
  FACE_LANDMARKS_TESSELATION: [],
  createFromOptions: async (wasm, options) => {
    if (!options.outputFaceBlendshapes) throw new Error('Blink scores must be requested by the face detector');
    return new Fixture();
  },
};
export const HandLandmarker = { HAND_CONNECTIONS: [] };
`

async function serve(route) {
  const url = new URL(route.request().url())
  if (url.origin !== origin) return route.abort()
  if (/^\/assets\/vision_bundle-.*\.js$/.test(url.pathname)) {
    return route.fulfill({ contentType: 'text/javascript', body: fixtureDetector })
  }
  const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
  if (!file.startsWith(root + sep)) return route.abort()
  const contentTypes = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }
  try {
    return await route.fulfill({ body: await readFile(file), contentType: contentTypes[extname(file)] ?? 'application/octet-stream' })
  } catch {
    return route.fulfill({ status: 404 })
  }
}

const opts = { headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }
const browser = await chromium.launch({ ...opts, channel: 'chrome' }).catch(() => chromium.launch(opts))
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1.25,
    reducedMotion: 'reduce', serviceWorkers: 'block' })
  await context.grantPermissions(['camera'], { origin })
  await context.route('**/*', serve)
  await context.addInitScript(() => {
    window.visualTestPoint = { x: .5, y: .5 }
    window.visualTestClosedUntil = -1
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  await page.getByRole('button', { name: 'Skip check-in', exact: true }).click()
  await page.locator('#startup').waitFor({ state: 'detached' })
  async function openCamera() {
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('button', { name: 'All apps', exact: true }).click()
    await page.getByRole('region', { name: 'Start menu', exact: true }).getByRole('button', { name: 'Camera', exact: true }).click()
  }
  async function launchApp(name) {
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    const menu = page.getByRole('region', { name: 'Start menu', exact: true })
    await menu.getByRole('button', { name: 'All apps', exact: true }).click()
    await menu.getByRole('button', { name, exact: true }).click()
  }
  await openCamera()
  const camera = page.getByRole('region', { name: 'Camera settings' })
  const button = name => camera.getByRole('button', { name, exact: true })
  await button('Turn camera on').click()
  await button('Gaze').click()
  await camera.getByText('Tracking', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), false)
  await button('Calibrate gaze').click()
  await page.getByRole('dialog', { name: 'Calibrate gaze' }).waitFor()
  await camera.getByText('Gaze passed the alignment checks. Enable motion input to use it.', { exact: true }).waitFor({ timeout: 28_000 })
  await button('Check gaze alignment').click()
  await camera.getByText('Gaze center check passed.', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), true)

  await page.setViewportSize({ width: 1320, height: 900 })
  await camera.getByText('Calibrate the camera and display before enabling gaze.', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), false)
  await page.setViewportSize({ width: 1360, height: 900 })
  await camera.getByText('Calibrated for this camera and display.', { exact: true }).waitFor()
  await button('Mirror').click()
  await camera.getByText('Calibrate the camera and display before enabling gaze.', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), false)
  await button('Mirror').click()
  await camera.getByText('Calibrated for this camera and display.', { exact: true }).waitFor()
  await page.evaluate(() => { window.visualTestBadChecks = true })
  await button('Calibrate gaze').click()
  await camera.getByText('Gaze did not pass the independent alignment checks. The last passing alignment is still available.', { exact: true }).waitFor({ timeout: 28_000 })
  assert.equal(await button('Enable motion input').isEnabled(), true)
  await page.evaluate(() => { window.visualTestBadChecks = false })
  await page.reload()
  await page.getByRole('button', { name: 'Skip check-in', exact: true }).click()
  await page.locator('#startup').waitFor({ state: 'detached' })
  await openCamera()
  await button('Turn camera on').click()
  await button('Gaze').click()
  await camera.getByText('Tracking', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), false)
  await button('Confirm open eyes').click()
  await page.getByRole('dialog', { name: 'Confirm open eyes' }).waitFor()
  await camera.getByText('Open eyes confirmed for this camera.', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), true)

  const workspaceTiming = camera.getByLabel('Workspace dwell time', { exact: true })
  const typingTiming = camera.getByLabel('Typing dwell time', { exact: true })
  const editingTiming = camera.getByLabel('Editing dwell time', { exact: true })
  assert.equal(await typingTiming.inputValue(), '')
  assert.equal(await editingTiming.inputValue(), '1000')
  await workspaceTiming.selectOption('400')
  await button('Enable motion input').click()
  const mesh = button('Show mesh')
  await mesh.scrollIntoViewIfNeeded()
  await mesh.evaluate(element => {
    const box = element.getBoundingClientRect()
    window.visualTestPoint = { x: (box.left + box.width / 2) / innerWidth, y: (box.top + box.height / 2) / innerHeight }
  })
  await page.waitForFunction(() => {
    const cursor = document.querySelector('.gesture-cursor-armed:not([hidden])')
    const hit = cursor && document.elementFromPoint(parseFloat(cursor.style.left), parseFloat(cursor.style.top))
    return hit?.closest('button')?.textContent.includes('Show mesh')
  })
  await page.evaluate(() => {
    window.stillvoiceHadFocus = document.hasFocus.bind(document)
    document.hasFocus = () => false
  })
  await camera.getByText('Looking for movement', { exact: true }).waitFor()
  await page.waitForTimeout(700)
  assert.equal(await mesh.getAttribute('aria-pressed'), 'true', 'losing focus must cancel an unfinished dwell')
  await page.evaluate(() => { document.hasFocus = window.stillvoiceHadFocus })
  await camera.getByText('Tracking', { exact: true }).waitFor()
  await page.waitForTimeout(500)
  assert.equal(await mesh.getAttribute('aria-pressed'), 'true')
  await workspaceTiming.selectOption('2200')
  await typingTiming.selectOption('400')
  await editingTiming.selectOption('1800')
  await button('Disable motion input').click()
  await button('Practice typing').click()
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  let field = page.getByRole('textbox', { name: 'Practice text', exact: true })
  let space = page.getByRole('button', { name: 'Space', exact: true })
  let backspace = page.getByRole('button', { name: 'Backspace', exact: true })
  async function aim(button, label, armed = true) {
    await button.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
    if (armed) {
      await button.evaluate(element => {
        const box = element.getBoundingClientRect()
        window.visualTestPoint = {
          x: Math.min(.9, (box.left + box.width / 2) / innerWidth + .14),
          y: Math.max(.08, (box.top + box.height / 2) / innerHeight - .1),
        }
      })
      await page.waitForTimeout(320)
    }
    await button.evaluate(element => {
      const box = element.getBoundingClientRect()
      window.visualTestPoint = { x: (box.left + box.width / 2) / innerWidth, y: (box.top + box.height / 2) / innerHeight }
    })
    await page.waitForFunction(({ text, armed }) => {
      const cursor = document.querySelector(armed ? '.gesture-cursor-armed:not([hidden])' : '.gesture-cursor:not([hidden])')
      const button = cursor && document.elementFromPoint(parseFloat(cursor.style.left), parseFloat(cursor.style.top))?.closest('button')
      return ((button?.getAttribute('aria-label') || button?.textContent) ?? '').trim() === text
    }, { text: label, armed })
    await page.waitForTimeout(280)
  }
  async function dwell(target) {
    await target.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
    await target.evaluate(element => {
      const box = element.getBoundingClientRect()
      window.visualTestPoint = {
        x: Math.min(.9, (box.left + box.width / 2) / innerWidth + .14),
        y: Math.max(.08, (box.top + box.height / 2) / innerHeight - .1),
      }
    })
    await page.waitForTimeout(320)
    return target.evaluate(element => new Promise((resolve, reject) => {
      const box = element.getBoundingClientRect()
      const started = performance.now()
      function complete() {
        clearTimeout(deadline)
        resolve(performance.now() - started)
      }
      const deadline = setTimeout(() => {
        element.removeEventListener('click', complete)
        reject(new Error('Dwell did not select ' + (element.getAttribute('aria-label') || element.textContent.trim())))
      }, 6500)
      element.addEventListener('click', complete, { once: true })
      window.visualTestPoint = { x: (box.left + box.width / 2) / innerWidth, y: (box.top + box.height / 2) / innerHeight }
    }))
  }
  await aim(space, 'Space', false)
  await page.waitForTimeout(900)
  assert.equal(await field.inputValue(), '', 'gaze must not type before motion input is enabled')
  await page.getByRole('group', { name: 'Camera typing controls', exact: true }).getByRole('button', { name: 'Enable motion input', exact: true }).click()
  await aim(backspace, 'Backspace')
  await aim(space, 'Space')
  await page.evaluate(() => { window.visualTestClosedUntil = performance.now() + 150 })
  const typingStarted = performance.now()
  await page.waitForFunction(() => document.querySelector('[aria-label="Practice text"]').value === ' ')
  const typingTime = performance.now() - typingStarted
  assert.equal(await field.inputValue(), ' ')
  await page.evaluate(() => { window.visualTestClosedUntil = performance.now() + 150 })
  await page.waitForTimeout(800)
  assert.equal(await field.inputValue(), ' ', 'an ordinary blink must not type the same control again')
  const editTime = await dwell(backspace)
  assert.equal(await field.inputValue(), '')
  assert.ok(typingTime < 1900, 'Space must select before the workspace hold time. Observed ' + typingTime + ' ms')
  assert.ok(editTime >= 1700, 'Backspace must respect the editing hold time. Observed ' + editTime + ' ms')
  console.log('PASS configured typing and editing dwell activated at ' + Math.round(typingTime) + ' ms and ' + Math.round(editTime) + ' ms')
  await launchApp('Write')
  const write = page.getByRole('region', { name: 'Write window', exact: true })
  const createDraft = write.getByRole('button', { name: 'New draft', exact: true })
  if (await createDraft.count()) await createDraft.click()
  const draftKeys = write.getByRole('button', { name: 'Gesture keyboard', exact: true })
  if (await draftKeys.getAttribute('aria-pressed') !== 'true') await draftKeys.click()
  const draft = write.getByRole('textbox', { name: 'Draft', exact: true })
  const originalDraft = await draft.inputValue()
  await dwell(write.getByRole('button', { name: 'Space', exact: true }))
  assert.equal(await draft.inputValue(), ' ' + originalDraft)
  await dwell(write.getByRole('button', { name: 'Backspace', exact: true }))
  assert.equal(await draft.inputValue(), originalDraft)
  await openCamera()
  assert.equal(await typingTiming.inputValue(), '400')

  assert.equal(await button('Blink').isEnabled(), false)
  await button('Calibrate blink').click()
  await page.getByRole('dialog', { name: 'Calibrate blink' }).waitFor()
  await camera.getByText(/Blink calibration passed/).waitFor({ timeout: 20_000 })
  if (await button('Enable motion input').count()) await button('Enable motion input').click()
  await dwell(button('Blink'))
  assert.equal(await button('Blink').getAttribute('aria-pressed'), 'true')
  await button('Practice typing').click()
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  field = page.getByRole('textbox', { name: 'Practice text', exact: true })
  space = page.getByRole('button', { name: 'Space', exact: true })
  backspace = page.getByRole('button', { name: 'Backspace', exact: true })
  const blink = () => page.evaluate(() => { window.visualTestClosedUntil = performance.now() + 430 })
  await aim(space, 'Space')
  assert.equal(await field.inputValue(), '', 'gaze alone should not type when Blink is active')
  await page.evaluate(() => { window.visualTestClosedUntil = performance.now() + 90 })
  await page.waitForTimeout(420)
  assert.equal(await field.inputValue(), '', 'ordinary blinking should not type')
  await blink()
  await page.waitForFunction(() => document.querySelector('[aria-label="Practice text"]').value === ' ')
  await page.waitForTimeout(360)
  assert.equal(await field.inputValue(), ' ', 'one deliberate blink should type exactly once')
  await aim(backspace, 'Backspace')
  await blink()
  await page.waitForFunction(() => document.querySelector('[aria-label="Practice text"]').value === '')
  await page.waitForTimeout(400)
  assert.equal(await field.inputValue(), '', 'one deliberate blink should delete exactly once')
  await launchApp('Write')
  if (await draftKeys.getAttribute('aria-pressed') !== 'true') await draftKeys.click()
  const draftSpace = write.getByRole('button', { name: 'Space', exact: true })
  const draftBackspace = write.getByRole('button', { name: 'Backspace', exact: true })
  await aim(draftSpace, 'Space')
  await blink()
  await page.waitForFunction(text => document.querySelector('[aria-label="Draft"]').value === ' ' + text, originalDraft)
  await page.waitForTimeout(400)
  assert.equal(await draft.inputValue(), ' ' + originalDraft)
  await aim(draftBackspace, 'Backspace')
  await blink()
  await page.waitForFunction(text => document.querySelector('[aria-label="Draft"]').value === text, originalDraft)
  await page.waitForTimeout(400)
  assert.equal(await draft.inputValue(), originalDraft)
  await launchApp('Typing Practice')
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  field = page.getByRole('textbox', { name: 'Practice text', exact: true })
  space = page.getByRole('button', { name: 'Space', exact: true })
  backspace = page.getByRole('button', { name: 'Backspace', exact: true })

  const keyboard = page.getByRole('region', { name: 'Dwell keyboard', exact: true })
  const shortcutSettings = keyboard.getByRole('button', { name: 'Typing shortcuts', exact: true })
  await shortcutSettings.click()
  const shortcutEditor = keyboard.getByRole('region', { name: 'Saved typing shortcuts', exact: true })
  await shortcutEditor.getByRole('textbox', { name: 'Abbreviation', exact: true }).fill('rsv')
  await shortcutEditor.getByRole('textbox', { name: 'Expansion', exact: true }).fill('Review the science variables.')
  await shortcutEditor.getByRole('button', { name: 'Save shortcut', exact: true }).click()
  await shortcutSettings.click()
  await field.fill('rsv')
  await field.press('End')
  await aim(keyboard.getByRole('button', { name: 'Review shortcut rsv', exact: true }), 'Review shortcut rsv')
  await blink()
  const review = keyboard.getByRole('region', { name: 'Review expansion', exact: true })
  await review.waitFor()
  assert.equal(await field.inputValue(), 'rsv')
  await aim(review.getByRole('button', { name: 'Insert expansion', exact: true }), 'Insert expansion')
  await blink()
  await page.waitForFunction(() => document.querySelector('[aria-label="Practice text"]').value === 'Review the science variables.')
  await field.fill('')

  const motion = page.getByRole('group', { name: 'Camera typing controls', exact: true })
  const pause = motion.getByRole('button', { name: 'Pause motion input', exact: true })
  const resume = motion.getByRole('button', { name: 'Resume motion input', exact: true })
  const drift = motion.getByRole('button', { name: 'Check gaze alignment', exact: true })
  await motion.waitFor({ timeout: 5000 })
  await aim(pause, 'Pause motion input')
  await blink()
  await resume.waitFor()
  await aim(space, 'Space', false)
  await blink()
  await page.waitForTimeout(650)
  assert.equal(await field.inputValue(), '', 'a blink on a key must do nothing while paused')
  await aim(resume, 'Resume motion input')
  await blink()
  await pause.waitFor()
  await aim(drift, 'Check gaze alignment')
  await blink()
  await page.getByRole('dialog', { name: 'Check gaze alignment' }).waitFor()
  await motion.getByText('Gaze center check passed.', { exact: true }).waitFor()
  assert.equal(await resume.isEnabled(), true)
  assert.equal(await field.inputValue(), '')

  await page.evaluate(() => { window.visualTestDrift = true })
  await drift.click()
  await motion.getByText('Gaze drifted from the center. Calibrate again or use Face or switch input.', { exact: true }).waitFor()
  assert.equal(await resume.isEnabled(), false)
  await page.getByRole('button', { name: 'Switch scan', exact: true }).click()
  const scanner = page.getByRole('region', { name: 'Switch keyboard' })
  await scanner.getByRole('button', { name: 'Start scanning', exact: true }).click()
  assert.equal(await scanner.getByRole('button', { name: 'Use camera switch', exact: true }).count(), 0)
  await page.keyboard.press('Enter')
  await scanner.getByRole('button', { name: 'Back to groups', exact: true }).waitFor()
  assert.equal(await field.inputValue(), '')

  await openCamera()
  assert.equal(await button('Resume motion input').isEnabled(), false)
  await button('Face').click()
  await camera.getByText('Tracking', { exact: true }).waitFor()
  await button('Dwell').click()
  assert.equal(await button('Enable motion input').isEnabled(), true)
  await page.evaluate(() => { window.visualTestDropIris = true })
  assert.equal(await button('Enable motion input').isEnabled(), true, 'Face dwell must keep working without iris landmarks')
  await button('Gaze').click()
  await camera.getByText('Gaze needs a clear view of both eyes. Use Face for head pointing, or switch scanning.', { exact: true }).waitFor()
  assert.equal(await button('Enable motion input').isEnabled(), false)
  await page.evaluate(() => { window.visualTestDropIris = false; window.visualTestDropEyes = true })
  await camera.getByText('Both eyes need to be visible before gaze or blink selection can start. Face pointing still works with dwell.', { exact: true }).waitFor()
  await page.evaluate(() => { window.visualTestDropEyes = false; window.visualTestLatency = 320 })
  await camera.getByText('Tracking is too slow', { exact: true }).waitFor()
  await page.evaluate(() => { window.visualTestLatency = 0 })
  await button('Face').click()
  await camera.getByText('Tracking', { exact: true }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'Skip check-in', exact: true }).click()
  await page.locator('#startup').waitFor({ state: 'detached' })
  await openCamera()
  await button('Face').click()
  assert.equal(await workspaceTiming.inputValue(), '2200')
  assert.equal(await typingTiming.inputValue(), '400')
  assert.equal(await editingTiming.inputValue(), '1800')
  assert.deepEqual(errors, [])
  console.log('PASS gaze calibration, blink selection and reviewed shortcuts, in-place pause and alignment, switch scan and Face dwell fallback')
} finally {
  await browser.close()
}
