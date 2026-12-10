import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { apps } from '../src/core/workspace.mjs'
import release from '../package.json' with { type: 'json' }

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const origin = 'https://stillvoice.workspace.test'
const contentTypes = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
}

async function routeBuild(route) {
  const { pathname } = new URL(route.request().url())
  const file = resolve(dist, pathname === '/' || pathname === '/phone' ? 'index.html' : '.' + decodeURIComponent(pathname))
  if (!file.startsWith(dist + sep)) return route.fulfill({ status: 404, body: 'Unknown path' })
  try {
    if (!(await stat(file)).isFile()) return route.fulfill({ status: 404, body: 'Unknown path' })
    return route.fulfill({ body: await readFile(file), contentType: contentTypes[extname(file)] || 'application/octet-stream' })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return route.fulfill({ status: 404, body: 'Unknown path' })
  }
}

const taskbar = (page) => page.getByRole('navigation', { name: 'Taskbar', exact: true })
const appWindow = (page, name) => page.getByRole('region', { name: `${name} window`, exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const startMenu = (page) => page.getByRole('region', { name: 'Start menu', exact: true })
const boot = (page) => page.locator('#startup')
const mood = (page, name) => boot(page).getByRole('radio', { name, exact: true })

async function finishBoot(page, choice) {
  if (choice) {
    await mood(page, choice).check()
    assert.ok(await mood(page, choice).isChecked(), `${choice} was selected`)
  }
  await button(boot(page), choice ? 'Enter workspace' : 'Skip check-in').click()
  await boot(page).waitFor({ state: 'detached' })
  await taskbar(page).waitFor()
}

async function start(page) {
  await button(taskbar(page), 'Start').click()
  await startMenu(page).waitFor()
  return startMenu(page)
}

async function launchApp(page, name) {
  const menu = await start(page)
  await button(menu, 'All apps').click()
  await button(menu, name).click()
  const window = appWindow(page, name)
  await window.waitFor()
  return window
}

const routeContent = {
  study: (window) => window.getByRole('heading', { name: 'Today', exact: true }),
  write: (window) => window.getByRole('textbox', { name: 'Draft', exact: true }),
  files: (window) => window.getByRole('heading', { name: 'Writing drafts', exact: true }),
  reader: (window) => button(window, 'Open file'),
  focus: (window) => window.getByRole('heading', { name: 'Focus', exact: true }),
  calculator: (window) => window.getByRole('textbox', { name: 'Expression', exact: true }),
  camera: (window) => window.getByRole('region', { name: 'Camera settings', exact: true }),
  affect: (window) => window.getByRole('heading', { name: 'Affect Check', exact: true }),
  recorder: (window) => button(window, 'Record audio'),
  terminal: (window) => window.getByRole('heading', { name: 'Terminal', exact: true }),
  journal: (window) => window.getByRole('heading', { name: 'Journal', exact: true }),
  stillvoice: (window) => window.getByRole('heading', { name: 'Take a breath.', exact: true }),
  connect: (window) => button(window, 'Create pairing code'),
  settings: (window) => window.getByRole('heading', { name: 'Settings', exact: true }),
  flashcards: (window) => window.getByRole('heading', { name: 'Add a card', exact: true }),
  whiteboard: (window) => window.getByRole('img', { name: /^Drawing area/ }),
  lab: (window) => button(window, 'New experiment'),
  clock: (window) => button(window, 'Add alarm'),
  roster: (window) => button(window, 'Add student'),
  attendance: (window) => window.getByRole('heading', { name: 'Attendance', exact: true }),
  assignments: (window) => button(window, 'Teacher'),
  timetable: (window) => button(window, 'Add class'),
  grades: (window) => window.getByRole('heading', { name: 'Gradebook', exact: true }),
  notices: (window) => button(window, 'Post notice'),
  resources: (window) => button(window, 'Add resource'),
  modes: (window) => window.getByRole('heading', { name: 'Modes', exact: true }),
  reset: (window) => button(window, 'Begin grounding'),
  guide: (window) => window.getByRole('heading', { name: 'Guide', exact: true }),
  typing: (window) => button(window, 'Start practice'),
  about: (window) => window.getByRole('heading', { name: 'About PC', exact: true }),
  browser: (window) => window.getByRole('textbox', { name: 'Search or enter address', exact: true }),
}

function savedSelection(textbox) {
  return textbox.evaluate((field) => ({ start: field.selectionStart, end: field.selectionEnd, body: field.value }))
}

function assertVisibleTargets(targets) {
  assert.ok(targets.length > 0, 'there are visible touch targets')
  for (const target of targets) {
    assert.ok(target.left >= -1 && target.right <= 391, `${target.label} fits inside 390px`)
    assert.ok(target.width >= 48 && target.height >= 48, `${target.label} is a 48px touch target`)
  }
}

const browserArgs = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
const launch = { headless: true, channel: process.env.STILLVOICE_CHROME_CHANNEL || 'chrome', args: browserArgs }
const browser = await chromium.launch(launch).catch((error) => {
  if (process.env.STILLVOICE_CHROME_CHANNEL) throw error
  return chromium.launch({ headless: true, args: browserArgs })
})
const errors = []
async function workspace(width, height, { pathname = '/', reducedMotion = 'reduce', configure } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, permissions: ['microphone'] })
  await context.route(`${origin}/**`, routeBuild)
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (error) => errors.push(error.message))
  await configure?.(page)
  await page.goto(origin + pathname, { waitUntil: 'commit' })
  return page
}

async function verifyBreathingPrelude() {
  const page = await workspace(1024, 686, { reducedMotion: 'no-preference' })
  await page.locator('.boot-emblem').waitFor()
  const motion = await page.evaluate(() => {
    const logo = document.querySelector('.boot-emblem')
    const animation = logo?.getAnimations()[0]
    if (!animation) return null
    animation.pause()
    const duration = Number(animation.effect.getTiming().duration)
    const sample = time => {
      animation.currentTime = time
      return new DOMMatrixReadOnly(getComputedStyle(logo).transform).a
    }
    return [sample(0), sample(duration * .45), sample(duration - 1)]
  })
  assert.ok(motion && motion[1] > motion[0] + .08 && motion[1] > motion[2] + .08,
    'the boot mark must expand and contract in one prelude')
  await button(boot(page), 'Continue to check-in').click()
  assert.equal(await boot(page).getByRole('heading', { name: 'How are you feeling?' })
    .evaluate(heading => document.activeElement === heading), true)
  await page.context().close()

  const reduced = await workspace(390, 700)
  await reduced.locator('.boot-emblem').waitFor()
  assert.deepEqual(await reduced.evaluate(() => {
    const logo = document.querySelector('.boot-emblem')
    return [logo?.getAnimations().length, getComputedStyle(document.querySelector('.boot-breath-cue')).visibility]
  }), [0, 'hidden'])
  await finishBoot(reduced)
  await reduced.context().close()
  console.log('Verified breathing startup, reduced motion, and keyboard focus after skipping the prelude.')
}

async function verifyMoodTransitions() {
  const page = await workspace(1280, 850, { reducedMotion: 'no-preference' })
  await button(boot(page), 'Continue to check-in').click()
  const layers = boot(page).locator('.mood-art[data-art]')
  await layers.first().waitFor({ state: 'attached' })
  assert.equal(await layers.count(), 4)
  const visible = id => page.waitForFunction(expected =>
    [...document.querySelectorAll('.mood-art[data-art]')].every(layer =>
      Number(getComputedStyle(layer).opacity) === (layer.dataset.art === expected ? 1 : 0)), id)
  await visible('steady')
  await mood(page, 'Focused').check()
  assert.ok(await layers.evaluateAll(items => items.some(item => item.getAnimations()
    .some(animation => animation.transitionProperty === 'opacity'))), 'changing mood crossfades the artwork')
  await visible('focused')
  await mood(page, 'Tired').check()
  await mood(page, 'Overwhelmed').check()
  await visible('overwhelmed')
  assert.equal(await mood(page, 'Overwhelmed').isChecked(), true)
  await button(boot(page), 'Pause animation').click()
  await mood(page, 'Steady').check()
  await visible('steady')
  assert.ok(await layers.evaluateAll(items => items.every(item => !item.getAnimations().length)))
  await finishBoot(page, 'Steady')
  await page.context().close()

  const reduced = await workspace(390, 700)
  await mood(reduced, 'Tired').check()
  const state = await boot(reduced).locator('.mood-art[data-art="tired"]').evaluate(layer =>
    [getComputedStyle(layer).opacity, layer.getAnimations().length, document.documentElement.scrollWidth])
  assert.deepEqual(state, ['1', 0, 390])
  await finishBoot(reduced, 'Tired')
  await reduced.context().close()
  console.log('Verified four paper mood treatments, interrupted crossfades, pause and mobile reduced motion.')
}

async function verifyPaperWorkspace() {
  const page = await workspace(1536, 960)
  await finishBoot(page, 'Steady')
  const home = page.getByRole('region', { name: 'Your workspace', exact: true })
  await home.getByRole('heading', { name: 'Your workspace', exact: true }).waitFor()
  assert.equal(await home.getByText('History draft', { exact: true }).count(), 1)
  assert.equal(await home.getByText('Finish history draft', { exact: true }).count(), 1)
  await button(home, 'Resume writing').click()
  const write = appWindow(page, 'Write')
  await routeContent.write(write).fill('Paper workspace persistence check.')
  await button(write, 'Maximize window').click()
  assert.equal(await write.evaluate(window => {
    const area = window.closest('.desk-area').getBoundingClientRect()
    const bounds = window.getBoundingClientRect()
    return Math.abs(bounds.width - area.width) <= 1 && Math.abs(bounds.height - area.height) <= 1
  }), true)
  await button(write, 'Close window').click()
  assert.equal(await button(taskbar(page), 'Write').count(), 0)
  await home.waitFor()
  const homeLayout = () => home.evaluate(view => {
    const draft = view.querySelector('.home-continue').getBoundingClientRect()
    return [draft.x, draft.y, draft.width, draft.height, getComputedStyle(view.closest('.desktop')).backgroundImage]
  })
  const everydayLayout = await homeLayout()
  const launcher = await start(page)
  await launcher.getByRole('heading', { name: 'Pinned', exact: true }).waitFor()
  await home.getByRole('heading', { name: 'Your workspace', exact: true }).waitFor()
  await home.getByRole('region', { name: 'Today', exact: true }).waitFor()
  assert.deepEqual(await homeLayout(), everydayLayout, 'Start leaves the dashboard and wallpaper in place')
  assert.equal(await launcher.locator('.paper-app-icon').count(), 6)
  await button(launcher, 'All apps').click()
  assert.equal(await launcher.locator('.paper-app-icon').count(), apps.length)
  await button(launcher, 'Settings').click()
  const settings = appWindow(page, 'Settings')
  await button(taskbar(page), 'Settings').waitFor()
  assert.equal(await taskbar(page).locator('.pin.is-current').count(), 1)
  await button(settings, 'Enter full screen').click()
  await page.waitForFunction(() => document.fullscreenElement === document.documentElement)
  assert.equal(await taskbar(page).evaluate(bar =>
    Math.abs(bar.getBoundingClientRect().bottom - window.innerHeight) <= 1), true)
  await button(settings, 'Exit full screen').click()
  await page.waitForFunction(() => !document.fullscreenElement)
  await button(settings, 'Close window').click()
  assert.equal(await button(taskbar(page), 'Settings').count(), 0)
  await button(home, 'Start focus').click()
  await button(appWindow(page, 'Focus'), 'Pause').waitFor()
  const modes = await launchApp(page, 'Modes')
  await modes.getByRole('button', { name: /^Gentle/ }).click()
  await button(home, 'Tired').waitFor()
  assert.equal(await home.getByRole('region', { name: 'Today', exact: true }).count(), 0)
  assert.equal(await home.getByRole('navigation', { name: 'Workspace apps', exact: true }).count(), 0)
  const gentleLayout = await homeLayout()
  assert.ok(gentleLayout[2] < everydayLayout[2], 'Gentle uses a compact draft card')
  await page.keyboard.press('Control+Shift+Space')
  await startMenu(page).waitFor()
  assert.deepEqual(await homeLayout(), gentleLayout, 'the Start shortcut leaves the Gentle layout in place')
  await page.keyboard.press('Escape')
  await button(home, 'Resume writing').click()
  assert.equal(await routeContent.write(write).inputValue(), 'Paper workspace persistence check.')
  await launchApp(page, 'Modes')
  await modes.getByRole('button', { name: /^Everyday/ }).click()
  await home.getByRole('region', { name: 'Today', exact: true }).waitFor()
  await page.context().close()
  console.log('Verified the live paper dashboard, launcher icons, window maximize, fullscreen and focus timer.')
}

async function verifyFocusCardWithQuill() {
  const page = await workspace(1305, 850)
  await finishBoot(page, 'Steady')
  const home = page.getByRole('region', { name: 'Your workspace', exact: true })
  const focusCard = home.locator('.home-focus')
  await button(taskbar(page), 'Quill').click()
  await page.getByRole('complementary', { name: 'Quill companion', exact: true }).waitFor()
  for (const width of [1305, 1030, 1600]) {
    await page.setViewportSize({ width, height: 850 })
    const geometry = await focusCard.evaluate(card => {
      const timer = card.querySelector('time')
      const text = document.createRange()
      text.selectNodeContents(timer)
      const digits = text.getBoundingClientRect()
      const control = card.querySelector('button').getBoundingClientRect()
      return { gap: control.left - digits.right, buttonWidth: control.width }
    })
    assert.ok(geometry.gap >= 6, `no overlap between the digits and the play button at ${width}px (${geometry.gap}px gap)`)
    assert.ok(geometry.buttonWidth >= 44, 'the play button retains its target size')
  }
  await page.setViewportSize({ width: 1305, height: 850 })
  await button(focusCard, 'Start focus').click()
  await button(appWindow(page, 'Focus'), 'Pause').waitFor()
  await page.context().close()
  console.log('Verified the Focus timer and play button fit alongside Quill and the button starts a session.')
}

async function verifyFileExplorer() {
  const page = await workspace(1200, 820)
  const folder = await mkdtemp(resolve(tmpdir(), 'stillvoice-files-'))
  const nested = resolve(folder, 'Science')
  const notes = resolve(nested, 'notes.txt')
  await mkdir(nested)
  await writeFile(notes, 'Notes from a device folder.')
  try {
    await finishBoot(page)
    const files = await launchApp(page, 'Files')
    await button(files, 'New folder').click()
    await files.getByLabel('Folder name', { exact: true }).fill('Research')
    await button(files, 'Create folder').click()
    await files.getByLabel('Choose documents to import', { exact: true }).setInputFiles({
      name: 'observations.txt', mimeType: 'text/plain', buffer: Buffer.from('Saved workspace observations.'),
    })
    await button(files, 'Rename observations.txt').click()
    await files.getByLabel('File name', { exact: true }).fill('Field notes.txt')
    await button(files, 'Save name').click()
    await button(files, 'Move Field notes.txt').click()
    await files.getByLabel('Destination folder', { exact: true }).selectOption({ label: 'Research' })
    await button(files, 'Move file').click()
    await button(files, 'Research').click()
    await files.getByText('Field notes.txt', { exact: true }).waitFor()
    await page.reload()
    await finishBoot(page)
    await button(files, 'Research').click()
    await files.getByText('Field notes.txt', { exact: true }).waitFor()
    await files.getByLabel('Choose a device folder', { exact: true }).setInputFiles(folder)
    await button(files, 'Science').click()
    await button(files, 'Read notes.txt').click()
    await appWindow(page, 'Reader').getByText('Notes from a device folder.', { exact: true }).waitFor()
    assert.equal(await readFile(notes, 'utf8'), 'Notes from a device folder.')
  } finally {
    await page.context().close()
    await unlink(notes)
    await rmdir(nested)
    await rmdir(folder)
  }
  console.log('Verified workspace import, rename and move persist, and selected device folders open in Reader.')
}

async function installCheckIn(page, { available = true, recoveryId = '' } = {}) {
  await page.addInitScript(({ available, recoveryId }) => {
    globalThis.__checkInProbe = { media: 0, workers: 0, suspends: 0 }
    const devices = navigator.mediaDevices
    if (devices?.getUserMedia) {
      const original = devices.getUserMedia.bind(devices)
      devices.getUserMedia = function (...args) {
        globalThis.__checkInProbe.media += 1
        return original.apply(this, args)
      }
    }
    const NativeWorker = globalThis.Worker
    if (NativeWorker) {
      globalThis.Worker = class extends NativeWorker {
        constructor(...args) {
          globalThis.__checkInProbe.workers += 1
          super(...args)
        }
      }
    }
    class FakeRecognition {
      static available() { return Promise.resolve('available') }
      start() {
        this.onstart?.()
        queueMicrotask(() => {
          this.onresult?.({ results: [[{ transcript: 'pending review नमस्ते' }]] })
          this.onend?.()
        })
      }
      stop() { this.onend?.() }
    }
    globalThis.SpeechRecognition = FakeRecognition
    if (recoveryId) {
      const state = {
        schema: 1, activeDraftId: 'recovered', resumeApp: null,
        drafts: [{ id: 'recovered', title: 'Recovered draft', body: 'Recovered body', selectionStart: 1, selectionEnd: 4, revision: 2, history: [], updatedAt: 1 }],
        tasks: [], settings: {}, tools: {},
      }
      localStorage.setItem('stillvoice.recovery.complete.' + recoveryId, JSON.stringify({ id: recoveryId, label: 'Recovered preview', completedAt: 1 }))
      localStorage.setItem('stillvoice.workspace.v1.recovery.' + recoveryId, JSON.stringify(state))
    }
    const suspended = new Set()
    globalThis.__suspendCheckIn = () => { for (const listener of suspended) listener() }
    globalThis.stillvoiceDesktop = {
      privateCheckInAvailable: async () => {
        if (available === 'reject') throw new Error('denied')
        return available === true
      },
      onVoiceSuspended: callback => {
        globalThis.__checkInProbe.suspends += 1
        suspended.add(callback)
        return () => suspended.delete(callback)
      },
    }
  }, { available, recoveryId })
}

async function savedWorkspace(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('stillvoice.workspace.v1'))
    return JSON.parse(localStorage.getItem(key))
  })
}

async function verifyPrivateCheckIn() {
  const plain = await workspace(1100, 760)
  await finishBoot(plain)
  const plainFocus = await launchApp(plain, 'Focus')
  assert.equal(await plainFocus.getByRole('button', { name: 'Check in now', exact: true }).count(), 0)
  await plain.context().close()

  for (const available of [false, 'reject']) {
    const denied = await workspace(1100, 760, { configure: page => installCheckIn(page, { available }) })
    await finishBoot(denied)
    const deniedFocus = await launchApp(denied, 'Focus')
    assert.equal(await deniedFocus.getByRole('button', { name: 'Check in now', exact: true }).count(), 0)
    await denied.evaluate(() => { globalThis.__checkInProbe.suspends = 0 })
    await denied.waitForTimeout(300)
    assert.equal(await denied.evaluate(() => globalThis.__checkInProbe.suspends), 0)
    await denied.context().close()
  }

  const outside = []
  const page = await workspace(1200, 820, { configure: async current => {
    await current.clock.install({ time: new Date('2026-01-05T09:00:00.000Z') })
    await installCheckIn(current)
    current.on('request', request => {
      const url = request.url()
      if (!url.startsWith(origin) && !url.startsWith('data:')) outside.push(url)
    })
  }})
  let downloads = 0
  page.on('download', () => { downloads += 1 })
  await finishBoot(page)
  await page.bringToFront()
  const focus = await launchApp(page, 'Focus')
  const probesAtBoot = await page.evaluate(() => ({ ...globalThis.__checkInProbe }))
  assert.equal(await focus.getByRole('button', { name: 'Start reminders', exact: true }).count(), 0)
  await button(focus, 'Start').click()
  await button(focus, 'Start reminders').click()
  await button(focus, 'Stop reminders').click()
  await page.clock.fastForward(10 * 60_000)
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  await button(focus, 'Start reminders').click()
  await button(focus, 'Pause').click()
  await page.clock.fastForward(10 * 60_000)
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  await button(focus, 'Resume').click()
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  await button(focus, 'Start reminders').click()
  await page.clock.fastForward(10 * 60_000 + 1000)
  await focus.getByText('Check-in available', { exact: true }).waitFor({ timeout: 15000 })
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 1)
  await page.clock.fastForward(1000)
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 1)
  await button(focus, 'Check in now').click()
  const card = focus.getByRole('region', { name: 'Private check-in', exact: true })
  await card.waitFor()
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  assert.equal(await card.locator('[data-voice-nav]').count(), 0)
  assert.equal(await card.getByRole('button', { name: 'Take a break', exact: true }).count(), 1)
  await button(card, 'High').click()
  await button(card, 'Worried').click()
  await button(card, 'Show my check-in').click()
  await card.getByText('You chose High, Worried.', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Check in again')
  await button(card, 'Check in again').click()
  await button(card, 'Low').click()
  await button(card, 'Show my check-in').click()
  await card.getByText('Your reported pressure is lower than your last check-in in this card.', { exact: true }).waitFor()
  await button(card, 'Close check-in').click()
  await card.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Check in now')
  await page.clock.fastForward(2 * 60_000)
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  const storedFocus = await savedWorkspace(page)
  assert.equal(JSON.stringify(storedFocus).includes('self_report'), false)
  assert.equal(JSON.stringify(storedFocus).includes('worried'), false)
  await button(focus, 'Check in now').click()
  await button(card, 'Take a break').click()
  await button(appWindow(page, 'StillVoice'), 'Resume workspace').click()
  await focus.getByText('Paused', { exact: true }).waitFor()
  await button(focus, 'Resume').waitFor()

  const quick = page.getByRole('region', { name: 'Quick settings', exact: true })
  await button(focus, 'End').click()
  await button(focus, 'Start').click()
  await button(focus, 'Start reminders').waitFor()
  await button(taskbar(page), 'Quick settings').click()
  await button(quick, 'Do not disturb').click()
  await button(taskbar(page), 'Quick settings').click()
  assert.equal(await focus.getByRole('button', { name: 'Start reminders', exact: true }).count(), 0)
  await button(focus, 'Check in now').click()
  await card.waitFor()
  await button(card, 'Skip').click()
  await button(taskbar(page), 'Quick settings').click()
  await button(quick, 'Do not disturb').click()
  await button(taskbar(page), 'Quick settings').click()
  await button(focus, 'Start reminders').waitFor()
  await button(focus, 'Start reminders').click()
  await page.clock.fastForward(11 * 60_000 + 1000)
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  assert.equal(await focus.getByRole('button', { name: 'Start reminders', exact: true }).count(), 0)

  await button(focus, 'Check in now').click()
  await button(taskbar(page), 'Start').click()
  await card.waitFor({ state: 'hidden' })
  await button(taskbar(page), 'Start').click()
  await card.waitFor({ state: 'hidden' })
  await button(focus, 'Check in now').click()
  await button(taskbar(page), 'Start').click()
  await button(page.getByRole('group', { name: 'Power', exact: true }), 'Sleep').click()
  await button(page.getByRole('region', { name: 'Sleep mode', exact: true }), 'Wake workspace').click()
  await card.waitFor({ state: 'hidden' })

  await button(taskbar(page), 'Quick settings').click()
  await button(quick, 'Enter Focus Lock').click()
  assert.equal(await focus.getByRole('button', { name: 'Check in now', exact: true }).count(), 0)
  await button(page, 'Close menu').click()
  await button(page.locator('.focus-ribbon'), 'Exit Focus Lock').click()
  await button(focus, 'Check in now').waitFor()
  await card.waitFor({ state: 'hidden' })

  await button(focus, 'Check in now').click()
  const other = await page.context().newPage()
  await other.goto('about:blank')
  await other.bringToFront()
  const blurred = await page.waitForFunction(() => !document.hasFocus(), null, { timeout: 1000 }).then(() => true).catch(() => false)
  if (!blurred) {
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    console.log('Injected window blur. Headless Chromium kept document focus when another page opened.')
  }
  await card.waitFor({ state: 'hidden' })
  await page.bringToFront()
  if (!blurred) await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await button(focus, 'Check in now').waitFor()
  await card.waitFor({ state: 'hidden' })
  await other.close()

  await button(focus, 'Check in now').click()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await card.waitFor({ state: 'hidden' })
  console.log('Injected pagehide closed the card. This is not an operating-system lock.')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await button(focus, 'Check in now').click()
  await page.evaluate(() => globalThis.__suspendCheckIn())
  await card.waitFor({ state: 'hidden' })
  console.log('Injected voice-suspend closed the card. This is wiring, not a physical lock or sleep.')

  await page.reload()
  await finishBoot(page)
  await focus.getByRole('heading', { name: 'Private check-in', exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await focus.getByText('Check-in available', { exact: true }).count(), 0)
  assert.equal(JSON.stringify(await savedWorkspace(page)).includes('self_report'), false)
  const afterFocus = await page.evaluate(() => ({ ...globalThis.__checkInProbe }))
  assert.equal(afterFocus.media, probesAtBoot.media)
  assert.equal(afterFocus.workers, probesAtBoot.workers)
  assert.deepEqual(outside, [])
  assert.equal(downloads, 0)
  await page.context().close()

  const writer = await workspace(1200, 820, { configure: page => installCheckIn(page) })
  await finishBoot(writer)
  const write = await launchApp(writer, 'Write')
  const draft = write.getByRole('textbox', { name: 'Draft', exact: true })
  const sample = 'नोट्स café — अगला'
  await draft.fill(sample)
  await draft.evaluate(node => {
    node.focus()
    node.setSelectionRange(2, 6)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await writer.waitForFunction(() => {
    const state = JSON.parse(localStorage.getItem('stillvoice.workspace.v1'))
    const item = state.drafts.find(draft => draft.body.includes('café'))
    return item?.selectionStart === 2 && item?.selectionEnd === 6
  })
  await button(write, 'Dictate').click()
  const transcript = write.getByRole('textbox', { name: 'Review dictated text', exact: true })
  await transcript.waitFor()
  const before = await savedWorkspace(writer)
  const beforeDraft = before.drafts.find(item => item.body === sample)
  await button(write, 'Check in now').click()
  const writeCard = write.getByRole('region', { name: 'Private check-in', exact: true })
  assert.equal(await writeCard.getByRole('button', { name: 'Take a break', exact: true }).count(), 0)
  assert.equal(await writeCard.getByRole('button', { name: 'Start reminders', exact: true }).count(), 0)
  await button(writeCard, 'Frustrated').click()
  await button(writeCard, 'Show my check-in').click()
  await writeCard.getByText('You chose Frustrated.', { exact: true }).waitFor()
  assert.equal(await transcript.inputValue(), 'pending review नमस्ते')
  await button(writeCard, 'Close check-in').click()
  const after = await savedWorkspace(writer)
  const afterDraft = after.drafts.find(item => item.id === beforeDraft.id)
  assert.equal(afterDraft.body, sample)
  assert.equal(afterDraft.revision, beforeDraft.revision)
  assert.equal(afterDraft.selectionStart, 2)
  assert.equal(afterDraft.selectionEnd, 6)
  assert.equal(after.focus.status, before.focus.status)
  assert.equal(JSON.stringify(after).includes('frustrated'), false)
  assert.equal(await transcript.inputValue(), 'pending review नमस्ते')
  await button(write, 'Discard').click()
  await button(write, 'Take a break').click()
  await button(appWindow(writer, 'StillVoice'), 'Resume workspace').click()
  assert.equal(await draft.inputValue(), sample)
  assert.deepEqual(await draft.evaluate(node => [node.selectionStart, node.selectionEnd]), [2, 6])
  await writer.setViewportSize({ width: 390, height: 820 })
  await button(write, 'Check in now').click()
  assert.equal(await writer.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.equal(await writeCard.evaluate(node => node.getAnimations().length), 0)
  const settings = await launchApp(writer, 'Settings')
  await settings.getByRole('checkbox', { name: 'Larger text', exact: true }).check()
  await launchApp(writer, 'Write')
  assert.equal(await writer.evaluate(() => document.documentElement.scrollWidth <= 390), true)
  await writer.context().close()

  const recoveryId = 'ab'.repeat(32)
  const recovered = await workspace(1100, 760, {
    pathname: '/?recovery=' + recoveryId,
    configure: page => installCheckIn(page, { recoveryId }),
  })
  await finishBoot(recovered)
  const recoveredWrite = await launchApp(recovered, 'Write')
  await button(recoveredWrite, 'Check in now').click()
  await button(recoveredWrite.getByRole('region', { name: 'Private check-in', exact: true }), 'Skip').click()
  assert.equal(await recovered.evaluate(() => JSON.stringify(localStorage).includes('self_report')), false)
  await recovered.context().close()
  console.log('Verified private check-in opt-in, one reminder window, dismissal, draft safety, and no saved report.')
}

async function verifyQuillGuide() {
  const page = await workspace(390, 740)
  await finishBoot(page)
  await button(taskbar(page), 'Quill').click()
  const quill = page.getByRole('complementary', { name: 'Quill companion', exact: true })
  await quill.getByRole('textbox', { name: 'Ask Quill', exact: true }).fill('Open Guide')
  await button(quill, 'Send').click()
  const guide = appWindow(page, 'Guide')
  await button(quill, 'Close Quill').click()
  const typing = guide.getByRole('region', { name: 'Accessible typing', exact: true })
  const face = guide.getByRole('region', { name: 'Face control', exact: true })
  await typing.getByRole('heading', { name: 'Switch scan', exact: true }).waitFor()
  await typing.getByText('Typing language, corrections, and scan speed', { exact: true }).click()
  await typing.getByText('Use camera switch', { exact: true }).waitFor()
  await face.getByRole('heading', { name: 'Gaze and blink', exact: true }).waitFor()
  await face.getByText('Calibrate blink', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await button(face, 'Open Camera').click()
  await appWindow(page, 'Camera').getByRole('button', { name: 'Face', exact: true }).waitFor()
  await launchApp(page, 'Guide')
  await button(typing, 'Typing Practice').click()
  const practice = appWindow(page, 'Typing Practice')
  await button(practice, 'Start practice').click()
  await practice.getByRole('textbox', { name: 'Practice text', exact: true }).fill('A short practice session.')
  await button(practice, 'Finish practice').click()
  await practice.getByText('Words per minute', { exact: true }).waitFor()
  await page.context().close()
  console.log('Verified Quill launches Guide and the mobile walkthrough opens live Camera and Typing Practice.')
}

async function verifyVoiceNavigation() {
  const page = await workspace(1200, 820, { configure: page => page.addInitScript(() => {
    const replies = []
    globalThis.voiceTestReplies = replies
    globalThis.stillvoiceDesktop = {
      voiceAvailable: async () => true,
      voicePrepare: async () => {
        if (globalThis.failVoicePreparation) throw new Error('Test voice engine unavailable')
      },
      voiceCancel: async () => {},
      voiceRecognize: async () => {
        const next = replies.shift()
        if (next === null) return new Promise(resolve => {
          globalThis.finishVoiceRecognition = text => resolve({ text })
        })
        return { text: next ?? '' }
      },
    }
  }) })
  await finishBoot(page)
  const reader = await launchApp(page, 'Reader')
  const print = await page.context().newPage()
  await print.setContent('<p>Page one.</p><p style="break-before:page">Page two.</p>')
  const pdf = await print.pdf()
  await print.close()
  await page.bringToFront()
  await page.waitForFunction(() => document.hasFocus() && !document.hidden)
  await reader.locator('input[type=file]').setInputFiles({ name: 'Voice navigation.pdf', mimeType: 'application/pdf', buffer: pdf })
  await reader.getByText('Page 1 of 2', { exact: true }).waitFor()

  const list = page.getByRole('list', { name: 'Available numbers', exact: true })
  const numberFor = async label => {
    const target = list.getByRole('listitem').filter({ hasText: new RegExp('^\\d+\\. ' + label + '$') })
    return Number((await target.textContent()).split('.')[0])
  }
  const quick = page.getByRole('region', { name: 'Quick settings', exact: true })
  const openQuick = () => button(taskbar(page), 'Quick settings').click()
  await openQuick()
  await page.evaluate(() => { globalThis.failVoicePreparation = true })
  await button(quick, 'Voice command').click()
  await quick.getByText('The local voice model could not start. Try again.', { exact: true }).waitFor()
  await page.evaluate(() => { globalThis.failVoicePreparation = false })
  await page.evaluate(() => { globalThis.voiceTestReplies.push('show numbers') })
  await button(quick, 'Voice command').click()
  try {
    await list.waitFor({ timeout: 15_000 })
  } catch (error) {
    const status = await page.evaluate(() => ({
      focus: document.hasFocus(),
      hidden: document.hidden,
      voice: document.querySelector('.voice-command-controls [role="status"]')?.textContent,
      replies: globalThis.voiceTestReplies.length,
    }))
    throw new Error('The voice fixture did not show numbers. ' + JSON.stringify(status), { cause: error })
  }
  assert.doesNotMatch(await list.innerText(), /Previous|Save|Remove|Run/)
  const next = await numberFor('Next')
  await page.evaluate(number => { globalThis.voiceTestReplies.push('choose number ' + number) }, next)
  await page.getByText('Listening for a number. Say “choose number” and a displayed number.', { exact: true }).waitFor()
  await reader.getByText('Page 2 of 2', { exact: true }).waitFor({ timeout: 10_000 })
  await list.waitFor({ state: 'detached' })

  await openQuick()
  await button(quick, 'Show numbers').click()
  const previous = await numberFor('Previous')
  await page.evaluate(() => { globalThis.voiceTestReplies.push(null) })
  await button(page, 'Speak selection').click()
  await page.waitForFunction(() => typeof globalThis.finishVoiceRecognition === 'function', null, { timeout: 10_000 })
  await page.setViewportSize({ width: 1190, height: 815 })
  await list.waitFor({ state: 'detached' })
  await page.evaluate(number => globalThis.finishVoiceRecognition('select ' + number), previous)
  await openQuick()
  await quick.getByText('The workspace changed. Try the command again.', { exact: true }).waitFor()
  await reader.getByText('Page 2 of 2', { exact: true }).waitFor()
  await button(page, 'Close menu').click()

  await button(taskbar(page), 'Quill').click()
  const quill = page.getByRole('complementary', { name: 'Quill companion', exact: true })
  const ask = async text => {
    await quill.getByRole('textbox', { name: 'Ask Quill', exact: true }).fill(text)
    await button(quill, 'Send').click()
  }
  await ask('Previous page')
  await reader.getByText('Page 1 of 2', { exact: true }).waitFor()
  await ask('Scroll down')
  await quill.getByText('Scrolled down.', { exact: true }).waitFor()
  assert.ok(await reader.locator(':scope > :not(.caption)').evaluate(element => element.scrollTop > 0))
  await ask('Go back')
  await quill.waitFor({ state: 'detached' })
  await launchApp(page, 'Files')
  await openQuick()
  await page.evaluate(() => { globalThis.voiceTestReplies.push('go back') })
  await button(quick, 'Voice command').click()
  await reader.waitFor({ timeout: 10_000 })
  await openQuick()
  await page.evaluate(() => { globalThis.voiceTestReplies.push('Open Quill') })
  await button(quick, 'Voice command').click()
  await quill.waitFor({ timeout: 10_000 })
  await page.context().close()
  console.log('Verified spoken numbered navigation, opening Quill, late rejection, PDF movement, scrolling and back history.')
}

async function verifyJournal() {
  const journalPage = await workspace(1200, 820, { configure: page => page.addInitScript(() => {
    if (sessionStorage.getItem('journal-fixture')) return
    sessionStorage.setItem('journal-fixture', '1')
    localStorage.setItem('stillvoice.workspace.v1', JSON.stringify({
      schema: 1, activeDraftId: 'old-draft', resumeApp: 'study', tools: {},
      drafts: [{ id: 'old-draft', title: 'History notes', body: 'A treaty was signed here.', selectionStart: 2, selectionEnd: 8, revision: 6 }],
      campus: { assignments: [{ id: 'old-assignment', title: 'Analyze the treaty', subject: 'History', due: '2099-01-01', status: 'pending', checklist: '' }] },
    }))
    const request = indexedDB.open('stillvoice-local-files', 2)
    request.onupgradeneeded = () => {
      for (const name of ['documents', 'recordings', 'wallpapers']) request.result.createObjectStore(name, { keyPath: 'id' })
    }
    request.onsuccess = () => {
      const transaction = request.result.transaction('documents', 'readwrite')
      transaction.objectStore('documents').put({
        id: 'old-reading', name: 'Old notes.md', format: 'md', createdAt: 1,
        blob: new Blob(['A file from the earlier version.'], { type: 'text/markdown' }),
      })
      transaction.oncomplete = () => request.result.close()
    }
  }) })
  await finishBoot(journalPage)
  const journal = await launchApp(journalPage, 'Journal')
  await journal.getByRole('textbox', { name: 'New subject', exact: true }).fill('History')
  await button(journal, 'Add subject').click()
  await journal.getByText('Subject created.', { exact: true }).waitFor()
  const linkExisting = journal.getByLabel('Link existing work', { exact: true })
  await linkExisting.selectOption({ label: 'Draft · History notes' })
  await button(journal, 'Link work').click()
  await journal.getByText('Work linked to History.', { exact: true }).waitFor()
  await journal.getByRole('searchbox', { name: 'Search Journal', exact: true }).fill('treaty was signed')
  await button(journal, 'Open History notes').click()
  const oldDraft = appWindow(journalPage, 'Write')
  assert.deepEqual(await savedSelection(routeContent.write(oldDraft)), { start: 2, end: 8, body: 'A treaty was signed here.' })
  await oldDraft.getByLabel('Draft title').fill('Treaty notes')
  await routeContent.write(oldDraft).press('Control+End')
  await launchApp(journalPage, 'Journal')
  await button(journal, 'Open Treaty notes').click()
  assert.deepEqual(await savedSelection(routeContent.write(oldDraft)), { start: 2, end: 8, body: 'A treaty was signed here.' })

  await launchApp(journalPage, 'Journal')
  await linkExisting.selectOption({ label: 'Reading · Old notes.md' })
  await button(journal, 'Link work').click()
  await button(journal, 'Open Old notes.md').click()
  const journalReader = appWindow(journalPage, 'Reader')
  await journalReader.getByText('A file from the earlier version.', { exact: true }).waitFor()
  const pages = await journalPage.context().newPage()
  await pages.setContent('<p>Page one.</p><p style="break-before:page">Page two.</p>')
  const pagedPdf = await pages.pdf()
  await pages.close()
  await journalReader.locator('input[type=file]').setInputFiles({ name: 'Two pages.pdf', mimeType: 'application/pdf', buffer: pagedPdf })
  await journalReader.getByText('Page 1 of 2', { exact: true }).waitFor()
  await button(journalReader, 'Next').click()
  await journalReader.getByText('Page 2 of 2', { exact: true }).waitFor()
  await button(journalReader, 'Save reading to Journal').click()
  await journalReader.getByText('Reading saved in Journal.', { exact: true }).waitFor()
  await launchApp(journalPage, 'Journal')
  await journalPage.reload()
  await finishBoot(journalPage)
  await button(journal, 'Open Two pages.pdf').click()
  await journalReader.getByText('Page 2 of 2', { exact: true }).waitFor()

  await journalReader.getByText('Page 2 text', { exact: true }).click()
  const extracted = journalReader.locator('pre').filter({ hasText: 'Page two.' })
  await extracted.waitFor()
  await extracted.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const selection = document.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await button(journalReader, 'Save a passage').click()
  const excerpt = journalReader.getByLabel('Excerpt', { exact: true })
  assert.equal((await excerpt.inputValue()).trim(), 'Page two.')
  await journalReader.getByLabel('Note title', { exact: true }).fill('Second-page note')
  await journalReader.getByLabel('Your note', { exact: true }).fill('Check this detail later.')
  await excerpt.fill('Page one.')
  await button(journalReader, 'Save note').click()
  await journalReader.getByText('Use an excerpt from the displayed text.', { exact: true }).waitFor()
  await excerpt.fill('Page two.')
  await button(journalReader, 'Save note').click()
  await oldDraft.getByText('Note saved.', { exact: true }).waitFor()
  assert.equal(await routeContent.write(oldDraft).inputValue(), 'Page two.\n\nCheck this detail later.')
  await button(oldDraft, 'Open source').click()
  await journalReader.getByText('Page 2 of 2', { exact: true }).waitFor()
  await journalReader.getByText('Page 2 text', { exact: true }).click()
  await button(journalReader, 'Save a passage').click()
  await journalReader.getByLabel('Save as', { exact: true }).selectOption('card')
  await journalReader.getByLabel('Flashcard question', { exact: true }).fill('What does page two say?')
  await excerpt.fill('Page two.')
  await button(journalReader, 'Save flashcard').click()
  const cards = appWindow(journalPage, 'Flashcards')
  await cards.getByText('Flashcard saved.', { exact: true }).waitFor()
  await launchApp(journalPage, 'Journal')
  await button(journal, 'Open What does page two say?').click()
  await button(cards, 'Show answer').click()
  await cards.getByText('Page two.', { exact: true }).waitFor()
  await button(cards, 'Open source').click()
  await journalReader.getByText('Page 2 of 2', { exact: true }).waitFor()

  await launchApp(journalPage, 'Journal')
  const downloadWait = journalPage.waitForEvent('download')
  await button(journal, 'Export subject backup').click()
  const exported = await downloadWait
  assert.equal(exported.suggestedFilename(), 'History.stillvoice.json')
  const portable = await readFile(await exported.path(), 'utf8')
  await verifyBackup(portable)

  const historyAssignments = await launchApp(journalPage, 'Assignments')
  await button(historyAssignments, 'Mark submitted').click()
  await launchApp(journalPage, 'Journal')
  await journal.getByText(/Assignment · Submitted/).waitFor()
  await button(journal, 'Open Analyze the treaty').click()
  await journalPage.waitForFunction(() => document.activeElement?.querySelector('h2')?.textContent === 'Analyze the treaty')
  await launchApp(journalPage, 'Journal')
  const subjectId = await journal.getByRole('combobox', { name: /^Subject/ }).inputValue()
  await journalPage.evaluate(subject => {
    const key = 'stillvoice.workspace.v1'
    const current = JSON.parse(localStorage.getItem(key))
    current.focus = { ...current.focus, phase: 'focus', status: 'running', mode: 'pomodoro', durationMs: 60_000,
      started: Date.now() - 61_000, deadline: Date.now() - 1000, journalSubjectId: subject }
    localStorage.setItem(key, JSON.stringify(current))
  }, subjectId)
  await journalPage.reload()
  await finishBoot(journalPage)
  await journal.getByText('Focus block finished', { exact: true }).waitFor()
  const files = await launchApp(journalPage, 'Files')
  await button(files, 'Remove Old notes.md').click()
  await button(files, 'Remove file').click()
  await files.getByText('Imported file removed.', { exact: true }).waitFor()
  await button(files, 'Remove Two pages.pdf').click()
  await button(files, 'Remove file').click()
  await files.getByText('Two pages.pdf', { exact: true }).waitFor({ state: 'hidden' })
  await launchApp(journalPage, 'Journal')
  await journal.getByText('Source unavailable', { exact: true }).first().waitFor()
  assert.ok(await button(journal, 'Open Old notes.md').isDisabled())
  await button(journal, 'Open What does page two say?').click()
  await button(cards, 'Open source').click()
  await cards.getByText('The original source is unavailable.', { exact: true }).waitFor()
  await button(cards, 'Show answer').click()
  await cards.getByText('Page two.', { exact: true }).waitFor()
  await launchApp(journalPage, 'Journal')
  await journalPage.setViewportSize({ width: 390, height: 820 })
  assert.equal(await journalPage.evaluate(() => document.documentElement.scrollWidth), 390)
  await journalPage.context().close()
  console.log('Verified subject links, old storage, Journal search, draft and PDF restoration, source-linked notes and flashcards, activity, missing files, and mobile layout.')
}

async function verifyBackup(portable) {
  const clean = await workspace(1200, 820)
  await finishBoot(clean)
  const write = await launchApp(clean, 'Write')
  await routeContent.write(write).fill('An unrelated draft in the original profile.')
  const settings = await launchApp(clean, 'Settings')
  const backup = settings.getByRole('region', { name: 'Backup and recovery', exact: true })
  const upload = backup.locator('input[type=file]')
  const load = contents => upload.setInputFiles({ name: 'History.stillvoice.json', mimeType: 'application/json', buffer: Buffer.from(contents) })
  const altered = JSON.parse(portable)
  altered.data.label = 'Damaged backup'
  await load(JSON.stringify(altered))
  await backup.getByText('The backup checksum failed. Choose an intact copy.', { exact: true }).waitFor()
  assert.equal(await button(backup, 'Restore as a separate profile').count(), 0)

  await clean.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('stillvoice.recovery.complete.')) {
        Storage.prototype.setItem = original
        throw new Error('Simulated interruption before recovery profile publication.')
      }
      return original.call(this, key, value)
    }
  })
  await load(portable)
  await backup.getByText('Backup verified and ready to restore.', { exact: true }).waitFor()
  const restore = button(backup, 'Restore as a separate profile')
  await restore.click()
  await backup.getByText('Simulated interruption before recovery profile publication.', { exact: true }).waitFor()
  const open = button(backup, 'Open recovery profile · History')
  assert.equal(await open.count(), 0)
  await restore.click()
  await open.waitFor()
  await open.click()
  await clean.waitForURL(/\?recovery=[a-f0-9]{64}$/)
  await finishBoot(clean)
  const journal = appWindow(clean, 'Journal')
  await button(journal, 'Open Treaty notes').click()
  assert.deepEqual(await savedSelection(routeContent.write(write)), { start: 2, end: 8, body: 'A treaty was signed here.' })
  await routeContent.write(write).fill('An edit made after recovery.')
  await launchApp(clean, 'Journal')
  await button(journal, 'Open What does page two say?').click()
  const card = appWindow(clean, 'Flashcards')
  await button(card, 'Open source').click()
  await appWindow(clean, 'Reader').getByText('Page 2 of 2', { exact: true }).waitFor()
  await launchApp(clean, 'Settings')
  await button(backup, 'Open original workspace').click()
  await clean.waitForURL(origin + '/')
  await finishBoot(clean)
  const original = await launchApp(clean, 'Write')
  assert.equal(await routeContent.write(original).inputValue(), 'An unrelated draft in the original profile.')
  await launchApp(clean, 'Settings')
  await load(portable)
  await backup.getByText('Backup verified and ready to restore.', { exact: true }).waitFor()
  await restore.click()
  await backup.getByText('History is ready to open.', { exact: true }).waitFor()
  assert.equal(await open.count(), 1)
  await open.click()
  await clean.waitForURL(/\?recovery=[a-f0-9]{64}$/)
  await finishBoot(clean)
  await launchApp(clean, 'Journal')
  await button(journal, 'Open Treaty notes').click()
  assert.equal(await routeContent.write(write).inputValue(), 'An edit made after recovery.')
  await clean.context().close()
  console.log('Verified subject export, corrupt backup rejection, safe retry, isolated restore, cited source, and original profile preservation.')
}

async function verifyTypingShortcuts() {
  const page = await workspace(1280, 900)
  await finishBoot(page)
  await button(taskbar(page), 'Write').click()
  const write = appWindow(page, 'Write')
  const draft = routeContent.write(write)
  const keys = write.getByRole('region', { name: 'Dwell keyboard', exact: true })
  await button(write, 'Gesture keyboard').click()
  await button(keys, 'Typing shortcuts').click()
  const saved = keys.getByRole('region', { name: 'Saved typing shortcuts', exact: true })
  const abbreviation = saved.getByRole('textbox', { name: 'Abbreviation', exact: true })
  const expansion = saved.getByRole('textbox', { name: 'Expansion', exact: true })
  const save = button(saved, 'Save shortcut')
  await abbreviation.fill('RSV')
  await expansion.fill('review the science variables')
  await save.click()
  await saved.getByText('Shortcut saved.', { exact: true }).waitFor()
  await abbreviation.fill('rsv')
  await expansion.fill('duplicate')
  await save.click()
  await saved.getByText('That abbreviation is already saved. Choose it below to edit it.', { exact: true }).waitFor()
  await button(keys, 'Typing shortcuts').click()

  const openReview = button(keys, 'Review shortcut rsv')
  const review = keys.getByRole('region', { name: 'Review expansion', exact: true })
  const insert = button(review, 'Insert expansion')
  await draft.fill('Check RSV')
  await draft.press('End')
  assert.equal(await draft.inputValue(), 'Check RSV')
  await openReview.click()
  await draft.press('Home')
  await review.getByText('The draft or shortcut changed.', { exact: false }).waitFor()
  assert.equal(await insert.isDisabled(), true)
  await button(review, 'Cancel review').click()
  await draft.press('End')
  await openReview.click()
  await review.getByRole('textbox', { name: 'Review expansion', exact: true }).fill('review the measured variables')
  await insert.click()
  assert.equal(await draft.inputValue(), 'Check review the measured variables')
  await button(keys, 'Undo').click()
  assert.deepEqual(await savedSelection(draft), { body: 'Check RSV', start: 9, end: 9 })

  await button(keys, 'Switch scan').click()
  const scanner = keys.getByRole('region', { name: 'Switch keyboard', exact: true })
  await scanner.getByLabel(/Scan speed/).selectOption('1800')
  await button(scanner, 'Start scanning').click()
  await button(scanner, 'Review shortcut rsv').and(scanner.locator('[aria-current=true]')).waitFor()
  await page.keyboard.press('Enter')
  await review.waitFor()
  await page.waitForTimeout(380)
  await button(scanner, 'Insert reviewed text').and(scanner.locator('[aria-current=true]')).waitFor()
  await page.keyboard.press('Space')
  assert.equal(await draft.inputValue(), 'Check review the science variables')
  await page.keyboard.press('Escape')

  await button(write, 'Typing Practice').click()
  const practice = appWindow(page, 'Typing Practice')
  await button(practice, 'Start practice').click()
  await button(practice, 'Full keyboard').click()
  const exercise = practice.getByRole('textbox', { name: 'Practice text', exact: true })
  await exercise.fill('rsv')
  await exercise.press('End')
  await button(practice, 'Review shortcut rsv').click()
  await button(practice, 'Insert expansion').click()
  assert.equal(await exercise.inputValue(), 'review the science variables')
  await button(practice, 'Back to Write').click()
  assert.equal(await draft.inputValue(), 'Check review the science variables')

  await page.reload()
  await finishBoot(page)
  await write.waitFor()
  await button(write, 'Gesture keyboard').click()
  await button(keys, 'Typing shortcuts').click()
  await button(saved, 'Edit shortcut rsv').click()
  assert.equal(await expansion.inputValue(), 'review the science variables')
  await button(saved, 'Remove shortcut').click()
  await saved.getByText('Shortcut removed.', { exact: true }).waitFor()
  await draft.fill('rsv')
  assert.equal(await openReview.count(), 0)
  await page.context().close()
  console.log('Verified local typing shortcuts, editable preview, stale caret protection, undo, switch confirmation, practice isolation and persistence.')
}

async function verifyWorkspace() {
  let releaseApp
  const appRelease = new Promise(resolve => { releaseApp = resolve })
  const focused = await workspace(1440, 900, {
    reducedMotion: 'no-preference',
    configure: page => page.route('**/assets/main-*.js', async route => {
      await appRelease
      await route.fallback()
    }),
  })
  try {
    await boot(focused).getByText('Starting workspace…', { exact: true }).waitFor()
    await boot(focused).getByRole('heading', { name: 'How are you feeling?', exact: true }).waitFor()
    assert.equal(await boot(focused).locator('.startup-credit').innerText(), 'Founded by Hansraj Tiwari')
    await boot(focused).getByRole('radio').nth(3).waitFor({ state: 'attached' })
    assert.equal(await boot(focused).getByRole('radio').count(), 4)
    assert.equal(await button(boot(focused), 'Enter workspace').isEnabled(), false)
    assert.equal(await focused.locator('#root .desktop').count(), 0)
  } finally {
    releaseApp()
  }
  await finishBoot(focused, 'Focused')
  await routeContent.focus(appWindow(focused, 'Focus')).waitFor()
  assert.equal(await focused.locator('#root .desktop').getAttribute('data-session-mood'), 'focused')
  assert.equal(await button(taskbar(focused), 'Open running focus session').count(), 0)
  await focused.reload()
  await boot(focused).getByRole('heading', { name: 'How are you feeling?', exact: true }).waitFor()
  assert.equal(await focused.locator('#startup input:checked').count(), 0)
  await finishBoot(focused, 'Steady')
  assert.equal(await focused.locator('#root .desktop').getAttribute('data-session-mood'), 'steady')
  await focused.context().close()

  const overwhelmed = await workspace(1280, 800)
  await finishBoot(overwhelmed, 'Overwhelmed')
  await routeContent.stillvoice(appWindow(overwhelmed, 'StillVoice')).waitFor()
  assert.equal(await overwhelmed.locator('.desktop.quiet[data-session-mood="overwhelmed"]').count(), 1)
  await overwhelmed.context().close()

  const tired = await workspace(390, 640)
  await boot(tired).getByRole('heading', { name: 'How are you feeling?', exact: true }).waitFor()
  assert.equal(await tired.evaluate(() => document.documentElement.scrollWidth), 390)
  await finishBoot(tired, 'Tired')
  assert.equal(await tired.locator('.desktop.large-text.reduce-motion[data-session-mood="tired"]').count(), 1)
  await tired.getByRole('region', { name: 'Your workspace', exact: true }).getByText('History draft', { exact: true }).waitFor()
  assert.equal(await tired.getByRole('region', { name: 'Today', exact: true }).count(), 0)
  await tired.context().close()

  const phone = await workspace(390, 844, { pathname: '/phone' })
  await phone.getByRole('heading', { name: 'Companion', exact: true }).waitFor()
  await boot(phone).waitFor({ state: 'detached' })
  await phone.getByRole('textbox', { name: 'Pairing code from the PC', exact: true }).waitFor()
  await phone.context().close()
  console.log('Verified the boot credit, mood options, session effects, reload reset and direct phone pairing.')

  const desktop = await workspace(1440, 900)
  await finishBoot(desktop)
  const tray = taskbar(desktop)
  assert.deepEqual(await tray.getByRole('button').allTextContents().then(labels => labels.slice(0, 5)), ['Start', 'Study', 'Write', 'Quill', 'Quick settings'])
  await button(tray, 'Notifications').waitFor()
  assert.equal(await desktop.getByRole('complementary', { name: 'Quill companion' }).count(), 0)
  await desktop.getByRole('heading', { name: 'Your workspace', exact: true }).waitFor()

  const search = await start(desktop)
  await search.getByRole('textbox', { name: 'Search apps or drafts', exact: true }).fill('lab notebook')
  assert.deepEqual(await search.locator('.start-grid button').allTextContents(), ['Lab Notebook'])
  await search.getByRole('textbox', { name: 'Search apps or drafts', exact: true }).fill('History draft')
  await button(search, 'History draft').click()
  await routeContent.write(appWindow(desktop, 'Write')).waitFor()
  for (const entry of apps) {
    await routeContent[entry.id](await launchApp(desktop, entry.name)).waitFor()
  }
  console.log(`Verified the quiet taskbar, Start search, and ${apps.length} app routes.`)

  const studio = await workspace(1320, 850)
  await finishBoot(studio)
  await studio.keyboard.press('Control+Shift+Space')
  await startMenu(studio).waitFor()
  await studio.keyboard.press('Escape')
  await studio.keyboard.press('Control+Backslash')
  await studio.locator('.focus-ribbon').waitFor()
  await studio.keyboard.press('Escape')
  await studio.locator('.focus-ribbon').waitFor({state: 'detached'})
  const modes = await launchApp(studio, 'Modes')
  await modes.getByRole('button', { name: /^Reset/ }).click()
  await studio.locator('.desktop.quiet[data-session-mood="overwhelmed"]').waitFor()
  const reset = appWindow(studio, 'Reset Room')
  await button(reset, 'Begin grounding').click()
  await button(reset, 'Next').click()
  await reset.getByRole('heading', {name:'Notice what you can see'}).waitFor()
  await reset.getByLabel('My next small step').fill('Open one page of my notes')
  await button(reset, 'Save').click()
  await reset.getByText('Saved on this device.', {exact:true}).waitFor()
  const guide = await launchApp(studio, 'Guide')
  await studio.evaluate(() => window.dispatchEvent(new CustomEvent('stillvoice:direction', {detail:'up'})))
  await guide.getByText(/Direction detected/).waitFor()
  const about = await launchApp(studio, 'About PC')
  await about.getByText(release.version, {exact:true}).waitFor()
  await about.getByText('Founder', {exact:true}).waitFor()
  await about.getByText('Hansraj Tiwari', {exact:true}).waitFor()
  await about.getByText('Founder of StillVoice Workspace', {exact:true}).waitFor()
  const readerBrowser = await launchApp(studio, 'Browser')
  await routeContent.browser(readerBrowser).fill('attendance')
  await button(readerBrowser, 'Attendance').click()
  await routeContent.attendance(appWindow(studio, 'Attendance')).waitFor()
  await studio.context().close()
  console.log('Verified keyboard Start, reversible Focus Lock, live modes, grounding and private next step, Guide feedback, About PC, and browser workspace search.')

  const typing = await workspace(1440, 900)
  await finishBoot(typing)
  await button(taskbar(typing), 'Write').click()
  const typingWrite = appWindow(typing, 'Write')
  const typingDraft = routeContent.write(typingWrite)
  await typingDraft.fill('ne')
  await typingDraft.press('End')
  await button(typingWrite, 'Gesture keyboard').click()
  const entry = typingWrite.getByRole('region', {name:'Dwell keyboard', exact:true})
  await button(entry.getByRole('group', {name:'Word suggestions'}), 'need').click()
  assert.equal(await typingDraft.inputValue(),'need ')
  await button(entry,'Undo').click()
  assert.equal(await typingDraft.inputValue(),'ne')
  await typingDraft.fill('')
  await button(entry,'Full keyboard').click()
  await entry.getByLabel(/Typing language/).selectOption('hi')
  await button(entry,'क').click()
  await button(entry,'◌ि').click()
  await entry.getByLabel(/Typing language/).selectOption('or')
  await button(entry,'କ').click()
  await button(entry,'◌ି').click()
  assert.equal(await typingDraft.inputValue(),'कि' + 'କି')
  await entry.getByLabel(/Typing language/).selectOption('en')
  await typingDraft.fill('')
  await button(entry,'Switch scan').click()
  const scanner = entry.getByRole('region',{name:'Switch keyboard',exact:true})
  await scanner.getByLabel(/Scan speed/).selectOption('900')
  await button(scanner,'Start scanning').click()
  const letterGroup = button(scanner,'ETAOIN')
  await letterGroup.and(scanner.locator('[aria-current=true]')).waitFor()
  await typing.keyboard.press('Enter')
  const letter = button(scanner,'e')
  await letter.and(scanner.locator('[aria-current=true]')).waitFor()
  await typing.waitForTimeout(380)
  await letter.and(scanner.locator('[aria-current=true]')).waitFor()
  await typing.keyboard.press('Space')
  assert.equal(await typingDraft.inputValue(),'e')
  await typing.keyboard.press('Escape')
  await button(scanner,'Start scanning').waitFor()
  await button(typingWrite,'Typing Practice').click()
  const practice = appWindow(typing,'Typing Practice')
  await button(practice,'Start practice').click()
  await practice.getByLabel('Practice text').fill('I can take my time and write one sentence.')
  await button(practice,'Finish practice').click()
  await practice.getByRole('status').getByText('100%',{exact:true}).waitFor()
  await typing.context().close()
  console.log('Verified English suggestions and undo, Hindi and Odia combining marks, timed switch scanning, and isolated typing practice.')

  const roster = await launchApp(desktop, 'Class Roster')
  await roster.getByLabel('Name', { exact: true }).fill('Asha Nayak')
  await roster.getByLabel('Class', { exact: true }).fill('10A')
  await roster.getByLabel('Roll number').fill('12')
  await button(roster, 'Add student').click()
  await roster.getByText('Asha Nayak', { exact: true }).waitFor()
  const attendance = await launchApp(desktop, 'Attendance')
  await attendance.getByLabel('Attendance · Asha Nayak').selectOption('late')
  const [report] = await Promise.all([desktop.waitForEvent('download'), button(attendance, 'Export CSV').click()])
  assert.match(report.suggestedFilename(), /^attendance-/)
  assert.equal(await report.failure(), null)
  const assignment = await launchApp(desktop, 'Assignments')
  await button(assignment, 'Teacher').click()
  await assignment.getByLabel('Title', { exact: true }).fill('Local essay')
  await assignment.getByLabel('Subject', { exact: true }).fill('History')
  await assignment.getByLabel('Due date').fill('2026-01-01')
  await assignment.getByLabel('Checklist').fill('Read source')
  await button(assignment, 'Add assignment').click()
  await button(tray, 'Notifications').click()
  await desktop.getByRole('region', { name: 'Notifications', exact: true }).getByText('Local essay', { exact: true }).waitFor()
  await button(tray, 'Notifications').click()
  await button(assignment, 'Student').click()
  await assignment.getByRole('checkbox', { name: 'Read source' }).check()
  await assignment.getByLabel('Attach a draft').selectOption({ label: 'History draft' })
  await button(assignment, 'Mark submitted').click()
  await button(assignment, 'Teacher').click()
  await assignment.getByText('Submitted draft · History draft').click()
  await assignment.getByText(/The rain stopped/).waitFor()
  await assignment.getByLabel('Feedback').fill('Strong start.')
  await button(assignment, 'Mark reviewed').click()
  await assignment.getByText(/Strong start/).waitFor()
  console.log('Verified roster, dated attendance with CSV, deadline notifications, and submission review with attached draft.')

  await button(tray, 'Write').click()
  let write = appWindow(desktop, 'Write')
  let draft = routeContent.write(write)
  await button(write, 'Gesture keyboard').click()
  const keys = write.getByRole('region', { name: 'Dwell keyboard' })
  await draft.fill('')
  await button(keys, 'Shift').click()
  await button(keys, 'ABC').click()
  await button(keys, 'C').click()
  await button(keys, 'Space').click()
  await button(keys, '123…').click()
  await button(keys, '1–5').click()
  await button(keys, '1').click()
  await button(keys, 'Backspace').click()
  await button(keys, 'Undo').click()
  assert.equal(await draft.inputValue(), 'C 1')
  await button(write, 'Gesture keyboard').click()
  const body = 'The  rain stopped.\nI finished my first draft.'
  await draft.fill(body)
  await draft.press('Control+Home')
  await draft.press('ArrowRight')
  await draft.press('ArrowRight')
  await draft.press('Shift+End')
  const original = await savedSelection(draft)
  assert.deepEqual(original, { start: 2, end: body.indexOf('\n'), body })
  await button(write, 'Take a break').click()
  let stillVoice = appWindow(desktop, 'StillVoice')
  await routeContent.stillvoice(stillVoice).waitFor()
  await button(stillVoice, 'Resume workspace').click()
  write = appWindow(desktop, 'Write')
  draft = routeContent.write(write)
  assert.deepEqual(await savedSelection(draft), original)
  await desktop.reload()
  await finishBoot(desktop)
  await write.waitFor()
  assert.deepEqual(await savedSelection(draft), original)
  await button(write, 'Take a break').click()
  await routeContent.stillvoice(stillVoice).waitFor()
  await desktop.reload()
  await finishBoot(desktop)
  await write.waitFor()
  assert.deepEqual(await savedSelection(draft), original)
  console.log('Verified exact body and selection after StillVoice, reload, and reload during a break.')

  const focus = await launchApp(desktop, 'Focus')
  assert.equal(await focus.locator('time').innerText(), '25:00')
  await button(focus, 'Start').click()
  await focus.getByText(/^24:5[7-9]$/).waitFor()
  await button(tray, 'Open running focus session').waitFor()
  await button(focus, 'Pause').click()
  await focus.getByRole('status').getByText('Paused', { exact: true }).waitFor()
  await button(focus, 'End').click()
  assert.equal(await button(tray, 'Open running focus session').count(), 0)

  await button(tray, 'Quill').click()
  const quill = desktop.getByRole('complementary', { name: 'Quill companion', exact: true })
  const ask = quill.getByRole('textbox', { name: 'Ask Quill', exact: true })
  await ask.fill('Open Reader')
  await button(quill, 'Send').click()
  await routeContent.reader(appWindow(desktop, 'Reader')).waitFor()
  await quill.getByText('Reader opened.', { exact: true }).waitFor()
  await button(quill, 'Help me plan').click()
  await button(quill, 'Add to assignment').click()
  await button(quill, 'Close Quill').click()
  await button(tray, 'Study').click()
  await appWindow(desktop, 'Study').getByText('Identify the part you want to finish', { exact: true }).waitFor()
  console.log('Verified Focus deadlines, pause/end controls, Quill navigation and an applied study plan.')

  const sample = await desktop.context().newPage()
  await sample.setContent('<h1>Local PDF fixture</h1>')
  const pdf = await sample.pdf()
  await sample.close()
  const reader = await launchApp(desktop, 'Reader')
  await routeContent.reader(reader).waitFor()
  await reader.locator('input[type=file]').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: pdf })
  await reader.getByText('Page 1 of 1', { exact: true }).waitFor()
  await reader.getByText('Page 1 text', { exact: true }).click()
  await reader.getByText('Local PDF fixture', { exact: true }).waitFor()

  const recorder = await launchApp(desktop, 'Recorder')
  await recorder.getByRole('textbox', { name: 'Recording title', exact: true }).fill('Synthetic workspace clip')
  await button(recorder, 'Record audio').click()
  await button(tray, 'Mic on').waitFor()
  await recorder.getByText('0:01', { exact: true }).waitFor()
  await button(tray, 'Quick settings').click()
  await button(desktop.getByRole('region', { name: 'Quick settings', exact: true }), 'Stop microphone').click()
  await button(tray, 'Mic on').waitFor({ state: 'hidden' })
  await recorder.getByText('Synthetic workspace clip', { exact: true }).waitFor()
  console.log('Verified the shipped PDF worker, synthetic recording and global microphone stop.')

  await verifyJournal()

  if (await button(tray, 'Quick settings').getAttribute('aria-expanded') !== 'true') await button(tray, 'Quick settings').click()
  const systemPanel = desktop.getByRole('region', { name: 'Quick settings', exact: true })
  const brightness = systemPanel.getByRole('slider', { name: /Brightness/ })
  await brightness.focus()
  await brightness.press('Home')
  assert.equal(await brightness.inputValue(), '45')
  assert.equal(await desktop.locator('.brightness-layer').count(), 1)
  await brightness.press('End')
  assert.equal(await desktop.locator('.brightness-layer').count(), 0)
  await button(systemPanel, 'Wi-Fi').click()
  await systemPanel.getByRole('status').getByText(/browser is/).waitFor()
  await button(systemPanel, 'Settings').click()
  const settings = appWindow(desktop, 'Settings')
  await settings.getByLabel('Taskbar layout').selectOption('centered')
  await settings.getByLabel('Taskbar animation').selectOption('off')
  await settings.getByRole('checkbox', { name: 'Clock', exact: true }).check()
  assert.match(await tray.getAttribute('class'), /bar-centered/)
  assert.doesNotMatch(await tray.getAttribute('class'), /bar-motion/)
  await button(tray, 'Clock').waitFor()
  await settings.getByLabel('Language').selectOption('hi')
  await desktop.getByRole('button', { name: 'प्रारंभ', exact: true }).waitFor()
  await desktop.getByLabel(/भाषा/).selectOption('or')
  await desktop.getByRole('button', { name: 'ଆରମ୍ଭ', exact: true }).waitFor()
  await desktop.reload()
  await boot(desktop).getByRole('heading', { name: 'ଆପଣ କେମିତି ଅନୁଭବ କରୁଛନ୍ତି?', exact: true }).waitFor()
  await button(boot(desktop), 'ଏହି ପଦକ୍ଷେପ ଛାଡ଼ନ୍ତୁ').click()
  await desktop.getByLabel(/ଭାଷା/).selectOption('en')
  console.log('Verified brightness, Windows settings fallback, configurable taskbar, Hindi, Odia and boot localization after reload.')

  const alarmPage = await workspace(1200, 800, { configure: page => page.addInitScript(() => {
    localStorage.setItem('stillvoice.workspace.v1', JSON.stringify({
      schema: 1,
      settings: { volume: 0 },
      campus: { alarms: [{ id: 'test-alarm', label: 'Exhibition alarm', at: Date.now() - 1000 }] },
    }))
  }) })
  await finishBoot(alarmPage)
  await button(taskbar(alarmPage), 'Notifications').click()
  const alarmTray = alarmPage.getByRole('region', { name: 'Notifications', exact: true })
  await alarmTray.getByText('Exhibition alarm', { exact: true }).waitFor()
  await button(alarmTray, 'Dismiss Exhibition alarm').click()
  await alarmTray.getByText('No notifications', { exact: true }).waitFor()
  await alarmPage.context().close()
  console.log('Verified alarm delivery and dismissal through the notification tray.')

  const powerPage = await workspace(1440, 900, { reducedMotion: 'no-preference' })
  await finishBoot(powerPage)
  await button(taskbar(powerPage), 'Write').click()
  const powerDraft = routeContent.write(appWindow(powerPage, 'Write'))
  await powerDraft.fill('Keep this draft through every power action.')
  await powerDraft.press('Control+Home')
  await powerDraft.press('ArrowRight')
  const savedPowerDraft = await savedSelection(powerDraft)
  await button(await start(powerPage), 'Sleep').click()
  await powerPage.getByRole('region', { name: 'Sleep mode', exact: true }).waitFor()
  await button(powerPage, 'Wake workspace').click()
  assert.deepEqual(await savedSelection(powerDraft), savedPowerDraft)

  await button(await start(powerPage), 'Shut down').click()
  const blackScreen = powerPage.getByRole('region', { name: /Workspace shut down/ })
  await blackScreen.waitFor()
  assert.equal(await blackScreen.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(0, 0, 0)')
  assert.equal(await powerPage.locator('.desktop').evaluate(node => node.inert), true)
  await powerPage.keyboard.press('Control+Period')
  await blackScreen.waitFor({ state: 'detached' })
  assert.deepEqual(await savedSelection(powerDraft), savedPowerDraft)

  const pagesBeforeRestart = powerPage.context().pages().length
  await button(await start(powerPage), 'Restart').click()
  await powerPage.getByText('Restarting workspace…', { exact: true }).waitFor()
  await boot(powerPage).getByText('Starting workspace…', { exact: true }).waitFor()
  await finishBoot(powerPage)
  assert.equal(powerPage.context().pages().length, pagesBeforeRestart)
  assert.deepEqual(await savedSelection(powerDraft), savedPowerDraft)

  const rightClick = (locator) => locator.click({ button: 'right', position: { x: 12, y: 12 } })
  await rightClick(taskbar(powerPage))
  const taskbarContext = powerPage.getByRole('menu', { name: 'Taskbar menu', exact: true })
  await taskbarContext.getByRole('menuitem', { name: 'Align center', exact: true }).click()
  assert.match(await taskbar(powerPage).getAttribute('class'), /bar-centered/)
  await taskbar(powerPage).focus()
  await powerPage.keyboard.press('Shift+F10')
  await taskbarContext.getByRole('menuitem', { name: 'Taskbar settings', exact: true }).click()
  const personalize = appWindow(powerPage, 'Settings')
  await personalize.getByRole('checkbox', { name: 'Compact taskbar', exact: true }).check()
  assert.match(await powerPage.locator('.desktop').getAttribute('class'), /compact-bar/)
  const bareDesktop = powerPage.getByRole('main', { name: 'Desktop', exact: true })
  const desktopContext = powerPage.getByRole('menu', { name: 'Desktop menu', exact: true })
  await rightClick(bareDesktop)
  await desktopContext.getByRole('menuitem', { name: 'Personalize', exact: true }).click()
  const gallery = personalize.getByRole('group', { name: 'Wallpaper', exact: true })
  assert.equal(await gallery.getByRole('button').count(), 9)
  for (const [name, asset] of [['Monsoon Hills', 'monsoon-hills'], ['Chandipur Dawn', 'chandipur-dawn'], ['Indigo Dunes', 'indigo-dunes']]) {
    await button(gallery, name).click()
    assert.ok((await powerPage.locator('.desktop').evaluate(node => getComputedStyle(node).backgroundImage)).includes(asset + '.png'))
    const dimensions = await powerPage.evaluate(async file => {
      const image = new Image()
      image.src = '/wallpapers/' + file + '.png'
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, asset)
    assert.ok(dimensions[0] >= 1600 && dimensions[1] >= 900)
  }
  await button(gallery, 'Blue Tide').click()
  assert.equal(await powerPage.locator('.desktop').getAttribute('data-wallpaper'), 'tide')
  assert.match(await powerPage.locator('.desktop').evaluate(node => getComputedStyle(node).backgroundImage), /linear-gradient/)
  await personalize.getByLabel(/Accent color/).selectOption('ocean')
  assert.equal(await powerPage.locator('.desktop').getAttribute('data-accent'), 'ocean')
  const wallpaperImage = await powerPage.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 12
    canvas.height = 12
    const paint = canvas.getContext('2d')
    paint.fillStyle = '#3b7287'
    paint.fillRect(0, 0, 12, 12)
    return canvas.toDataURL().split(',')[1]
  })
  await personalize.getByLabel('Choose an image', { exact: true }).setInputFiles({ name: 'wallpaper-fixture.png', mimeType: 'image/png', buffer: Buffer.from(wallpaperImage, 'base64') })
  await powerPage.locator('.desktop[data-wallpaper="custom"]').waitFor()
  await rightClick(bareDesktop)
  await desktopContext.getByRole('menuitem', { name: 'Refresh', exact: true }).click()
  await powerPage.getByText('Refreshing workspace…', { exact: true }).waitFor()
  await finishBoot(powerPage)
  await powerPage.locator('.desktop[data-wallpaper="custom"][data-accent="ocean"]').waitFor()
  await assert.doesNotReject(() => personalize.getByRole('button', { name: 'wallpaper-fixture.png', exact: true }).waitFor())
  await powerPage.context().close()
  console.log('Verified Sleep, black shutdown and Ctrl+period, same-window restart, context menus, nine wallpapers, and retained personalization after Refresh.')

  const mobile = await workspace(390, 844)
  await finishBoot(mobile)
  const mobileTray = taskbar(mobile)
  assertVisibleTargets(await mobileTray.getByRole('button').evaluateAll((targets) => targets.map((element) => {
    const box = element.getBoundingClientRect()
    return { label: element.textContent.trim(), left: box.left, right: box.right, width: box.width, height: box.height }
  }).filter((box) => box.width > 0)))
  const mobileWrite = await launchApp(mobile, 'Write')
  await routeContent.write(mobileWrite).fill('A small-screen draft.')
  await button(mobileWrite, 'Take a break').click()
  await button(appWindow(mobile, 'StillVoice'), 'Resume workspace').click()
  assert.equal(await routeContent.write(mobileWrite).inputValue(), 'A small-screen draft.')
  await button(mobileTray, 'Quick settings').click()
  const quick = mobile.getByRole('region', { name: 'Quick settings', exact: true })
  await button(quick, 'Turn camera on').waitFor()
  await button(quick, 'Mic off · open dictation').waitFor()
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.deepEqual(errors, [])
  console.log('Verified 390px taskbar targets, navigation, draft return, quick settings and no browser exceptions.')
}

try {
  if (process.argv.includes('--journal')) await verifyJournal()
  else if (process.argv.includes('--voice-navigation')) await verifyVoiceNavigation()
  else if (process.argv.includes('--typing-shortcuts')) await verifyTypingShortcuts()
  else if (process.argv.includes('--boot-prelude')) await verifyBreathingPrelude()
  else if (process.argv.includes('--mood-transitions')) await verifyMoodTransitions()
  else if (process.argv.includes('--paper-workspace')) await verifyPaperWorkspace()
  else if (process.argv.includes('--focus-card')) await verifyFocusCardWithQuill()
  else if (process.argv.includes('--file-explorer')) await verifyFileExplorer()
  else if (process.argv.includes('--private-check-in')) await verifyPrivateCheckIn()
  else if (process.argv.includes('--quill-guide')) await verifyQuillGuide()
  else {
    await verifyBreathingPrelude()
    await verifyMoodTransitions()
    await verifyPaperWorkspace()
    await verifyFocusCardWithQuill()
    await verifyFileExplorer()
    await verifyPrivateCheckIn()
    await verifyQuillGuide()
    await verifyWorkspace()
    for (const context of browser.contexts()) await context.close()
    await verifyVoiceNavigation()
    await verifyTypingShortcuts()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
