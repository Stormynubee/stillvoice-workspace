import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const origin = 'https://stillvoice-camera.test'
const dist = resolve('dist')
const fixture = process.env.STILLVOICE_CAMERA_FIXTURE
const contentTypes = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.task': 'application/octet-stream',
  '.wasm': 'application/wasm',
}
const seenAssets = new Set()
const warnings = []

async function serve(route) {
  const url = new URL(route.request().url())
  if (url.origin !== origin) return route.abort()
  const fixtureRequest = url.pathname === '/__camera-fixture.png' && fixture
  const path = fixtureRequest ? fixture : resolve(dist, `.${url.pathname === '/' ? '/index.html' : url.pathname}`)
  if (!fixtureRequest && !path.startsWith(dist + sep)) return route.abort()
  try {
    const body = await readFile(path)
    if (url.pathname.startsWith('/models/')) seenAssets.add(url.pathname)
    return route.fulfill({ body, contentType: contentTypes[extname(path)] ?? 'application/octet-stream' })
  } catch {
    return route.fulfill({ status: 404 })
  }
}

async function captureCalls(context) {
  await context.addInitScript(({ fixture }) => {
    const devices = navigator.mediaDevices
    const fakeCamera = devices.getUserMedia.bind(devices)
    window.cameraConstraints = []
    window.cameraFixtureMode = 'face'
    window.cameraFixtureOffset = 0
    window.cameraTestStreams = []
    devices.getUserMedia = async (constraints) => {
      window.cameraConstraints.push(constraints)
      if (constraints.audio || !constraints.video) throw new Error('Camera fixture accepts video only')
      if (!fixture) {
        const stream = await fakeCamera(constraints)
        window.cameraTestStreams.push(stream)
        return stream
      }

      const source = new Image()
      source.src = '/__camera-fixture.png'
      await source.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const context = canvas.getContext('2d')
      const draw = () => {
        const region = window.cameraFixtureMode === 'hand'
          ? [510, 687, 245, 144]
          : [360, 301, 350, 342]
        context.fillStyle = '#272a27'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(source, ...region, window.cameraFixtureOffset, 0, canvas.width, canvas.height)
      }
      draw()
      const stream = canvas.captureStream(24)
      const track = stream.getVideoTracks()[0]
      const timer = setInterval(draw, 1000 / 24)
      const stop = track.stop.bind(track)
      track.stop = () => {
        clearInterval(timer)
        stop()
      }
      window.cameraTestStreams.push(stream)
      return stream
    }
  }, { fixture: Boolean(fixture) })
}

async function checkCamera({ useFixture }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' })
  await context.grantPermissions(['camera'], { origin })
  await context.route('**/*', serve)
  await captureCalls(context)
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') warnings.push(message.text())
  })
  page.on('pageerror', (error) => warnings.push(error.message))
  try {
    await page.goto(origin)
    await page.getByRole('button', { name: 'Skip check-in', exact: true }).click()
    await page.locator('#startup').waitFor({ state: 'detached' })
    async function openCamera() {
      await page.getByRole('button', { name: 'Start', exact: true }).click()
      await page.getByRole('button', { name: 'All apps', exact: true }).click()
      await page.getByRole('button', { name: 'Camera', exact: true }).click()
    }
    await openCamera()
    const camera = page.getByRole('region', { name: 'Camera settings' })
    const button = (name) => camera.getByRole('button', { name, exact: true })
    const mode = async (name) => {
      await button(name).click()
      await camera.getByText(/^(Looking for movement|Tracking|Tracking unavailable)$/).waitFor({ timeout: 15000 })
      const status = await camera.getByText(/^(Looking for movement|Tracking|Tracking unavailable)$/).textContent()
      assert.notEqual(status, 'Tracking unavailable', warnings.join('\n'))
      if (useFixture) await camera.getByText('Tracking', { exact: true }).waitFor({ timeout: 15000 })
      if (useFixture) return 'Tracking'
      return status
    }

    await button('Turn camera on').click()
    await camera.getByText('Camera on', { exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelector('.camera-preview video')?.videoWidth > 0)
    const [snapshot] = await Promise.all([page.waitForEvent('download'), button('Save snapshot').click()])
    assert.match(snapshot.suggestedFilename(), /^StillVoice-Camera.*\.png$/)
    assert.equal(await snapshot.failure(), null)
    assert.equal(await button('Mirror').getAttribute('aria-pressed'), 'true')
    await button('Mirror').click()
    assert.equal(await button('Mirror').getAttribute('aria-pressed'), 'false')

    if (useFixture) await page.evaluate(() => { window.cameraFixtureMode = 'hand' })
    const hand = await mode('Hand')
    assert.ok(seenAssets.has('/models/hand_landmarker.task'), 'bundled hand model was requested')
    if (useFixture) await page.evaluate(() => { window.cameraFixtureMode = 'face' })
    const face = await mode('Face')
    assert.ok(seenAssets.has('/models/face_landmarker.task'), 'bundled face model was requested')
    assert.ok([...seenAssets].some((path) => path.endsWith('.wasm')), 'bundled local WASM was requested')
    if (useFixture) {
      await camera.getByText('Tracking', { exact: true }).waitFor({ timeout: 15000 })
      await button('Recenter').click()
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.camera-preview canvas')
        return canvas?.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
      })
      await button('Show mesh').click()
      assert.equal(await button('Show mesh').getAttribute('aria-pressed'), 'false')
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.camera-preview canvas')
        return !canvas?.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
      })
      await page.evaluate(() => {
        const target = document.createElement('button')
        target.type = 'button'
        target.id = 'test-dwell-target'
        target.dataset.gesture = ''
        target.textContent = 'Synthetic dwell target'
        Object.assign(target.style, {
          position: 'fixed', zIndex: '9000', top: '43%', left: '55%', width: '25%', height: '14%',
        })
        window.testDwellClicks = 0
        target.onclick = () => { window.testDwellClicks += 1 }
        document.body.appendChild(target)
        window.cameraFixtureOffset = 32
      })
      await page.waitForFunction(() => document.querySelector('.gesture-cursor')?.hidden === false)
      await page.evaluate(() => new Promise((done) => setTimeout(done, 850)))
      assert.equal(await page.evaluate(() => window.testDwellClicks), 0)
      await page.evaluate(() => { window.cameraFixtureOffset = 0 })
      await page.evaluate(() => new Promise((done) => setTimeout(done, 450)))
      await button('Enable motion input').click()
      await page.evaluate(() => { window.cameraFixtureOffset = 32 })
      await page.waitForFunction(() => window.testDwellClicks === 1)
      await page.evaluate(() => new Promise((done) => setTimeout(done, 850)))
      assert.equal(await page.evaluate(() => window.testDwellClicks), 1)
      await page.evaluate(() => {
        document.getElementById('test-dwell-target').remove()
        window.cameraFixtureOffset = 0
      })
      async function switchWithCamera(offset) {
        await page.getByRole('navigation', { name: 'Taskbar' }).getByRole('button', { name: 'Write', exact: true }).click()
        const keys = page.getByRole('region', { name: 'Dwell keyboard', exact: true })
        await keys.getByRole('button', { name: 'Switch scan', exact: true }).click()
        const scanner = keys.getByRole('region', {name:'Switch keyboard', exact:true})
        await scanner.getByLabel(/Camera direction/).selectOption('right')
        await page.evaluate(() => {
          window.testSwitchEvents = 0
          window.addEventListener('stillvoice:typing-switch', () => { window.testSwitchEvents += 1 }, { once: true })
        })
        await scanner.getByRole('button', { name: 'Use camera switch', exact: true }).click()
        await page.waitForTimeout(600)
        await page.evaluate(value => { window.cameraFixtureOffset = value }, offset)
        await page.waitForFunction(() => window.testSwitchEvents === 1)
        await scanner.getByRole('button', { name: 'Pause scanning', exact: true }).click()
        await page.evaluate(() => { window.cameraFixtureOffset = 0 })
        await openCamera()
      }
      await page.waitForTimeout(400)
      await switchWithCamera(34)
      await page.evaluate(() => { window.cameraFixtureMode = 'hand' })
      await mode('Hand')
      await button('Recenter').click()
      await button('Enable motion input').click()
      await switchWithCamera(57)
      console.log('Verified single-motion scan selection with both face and hand landmark fixtures.')
    }

    await button('Off').click()
    await camera.getByText('Motion control off', { exact: true }).waitFor()
    await camera.getByText('Camera on', { exact: true }).waitFor()
    await button('Turn camera off').click()
    await camera.getByText('Camera off', { exact: true }).waitFor()
    const capture = await page.evaluate(() => ({
      constraints: window.cameraConstraints,
      states: window.cameraTestStreams.flatMap((stream) => stream.getTracks().map((track) => track.readyState)),
      previewCleared: document.querySelector('.camera-preview video').srcObject === null,
    }))
    assert.equal(capture.constraints.length, 1)
    assert.equal(capture.constraints[0].audio, false)
    assert.deepEqual(capture.states, ['ended'])
    assert.equal(capture.previewCleared, true)
    if (useFixture) await page.evaluate(() => { window.cameraFixtureMode = 'face' })
    const callsBeforeAffectPreview = await page.evaluate(() => window.cameraConstraints.length)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('button', { name: 'All apps', exact: true }).click()
    await page.getByRole('button', { name: 'Affect Check', exact: true }).click()
    const affect = page.getByRole('region', { name: 'Affect Check window' })
    const liveInputs = affect.getByRole('region', { name: 'Live inputs', exact: true })
    await liveInputs.getByRole('button', { name: 'Show preview', exact: true }).click()
    await liveInputs.getByText('Camera connected', { exact: false }).waitFor({ timeout: 15000 })
    await page.waitForFunction(() => document.querySelector('.affect-camera-preview video')?.videoWidth > 0, { timeout: 15000 })
    assert.equal(await page.evaluate(() => window.cameraConstraints.length), callsBeforeAffectPreview + 1,
      'Affect preview uses one camera stream rather than opening a parallel capture')
    if (useFixture) {
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.affect-camera-preview canvas')
        return canvas?.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
      }, { timeout: 15000 })
      await liveInputs.getByRole('button', { name: 'Hide face mesh', exact: true }).click()
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.affect-camera-preview canvas')
        return !canvas?.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
      })
    }
    await liveInputs.getByRole('button', { name: 'Hide preview', exact: true }).click()
    await liveInputs.locator('.affect-device-state').getByText('Camera off', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.cameraTestStreams.at(-1).getVideoTracks().every(track => track.readyState === 'ended')), true)
    console.log(`Camera passed with ${useFixture ? 'generated hand and face fixtures, including dwell' : 'Chromium fake device'}; Hand: ${hand}; Face: ${face}.`)
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream'],
})
try {
  await checkCamera({ useFixture: Boolean(fixture) })
} catch (error) {
  if (warnings.length) console.error(warnings.join('\n'))
  throw error
} finally {
  await browser.close()
}
