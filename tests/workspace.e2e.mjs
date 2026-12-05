import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { apps } from '../src/core/workspace.mjs'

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
  recorder: (window) => button(window, 'Record audio'),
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

try {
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
    assert.equal(await boot(focused).locator('.startup-credit').innerText(), 'Created by Hansraj Tiwari')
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
  assert.deepEqual(await tray.getByRole('button').allTextContents().then(labels => labels.slice(0, 5)), ['Start', 'Study', 'Write', 'Cirrus', 'Quick settings'])
  await button(tray, 'Notifications').waitFor()
  assert.equal(await desktop.getByRole('complementary', { name: 'Cirrus companion' }).count(), 0)
  await routeContent.study(appWindow(desktop, 'Study')).waitFor()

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
  await about.getByText('0.6.0', {exact:true}).waitFor()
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

  await button(tray, 'Cirrus').click()
  const cirrus = desktop.getByRole('complementary', { name: 'Cirrus companion', exact: true })
  const ask = cirrus.getByRole('textbox', { name: 'Ask Cirrus', exact: true })
  await ask.fill('Open Reader')
  await button(cirrus, 'Send').click()
  await routeContent.reader(appWindow(desktop, 'Reader')).waitFor()
  await cirrus.getByText('Reader opened.', { exact: true }).waitFor()
  await button(cirrus, 'Help me plan').click()
  await button(cirrus, 'Add to assignment').click()
  await button(cirrus, 'Close Cirrus').click()
  await button(tray, 'Study').click()
  await appWindow(desktop, 'Study').getByText('Identify the part you want to finish', { exact: true }).waitFor()
  console.log('Verified Focus deadlines, pause/end controls, Cirrus navigation and an applied study plan.')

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
  await personalize.locator('input[type="file"]').setInputFiles({ name: 'wallpaper-fixture.png', mimeType: 'image/png', buffer: Buffer.from(wallpaperImage, 'base64') })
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
} finally {
  await browser.close()
}
