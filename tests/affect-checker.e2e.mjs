import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const types = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm',
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  const file = resolve(dist, url.pathname === '/' ? 'index.html' : '.' + decodeURIComponent(url.pathname))
  if (!file.startsWith(dist + sep)) {
    response.writeHead(404)
    response.end()
    return
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error('missing')
    response.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' })
    response.end(await readFile(file))
  } catch {
    response.writeHead(404)
    response.end()
  }
})

await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
}).catch(() => chromium.launch({
  headless: true, channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
}))
const page = await browser.newPage({ viewport: { width: 839, height: 748 }, reducedMotion: 'reduce' })
await page.context().grantPermissions(['camera', 'microphone'], { origin })
const performanceSession = await page.context().newCDPSession(page)
await performanceSession.send('Performance.enable')
const readRendererMetrics = async () => Object.fromEntries((await performanceSession.send('Performance.getMetrics')).metrics.map(metric => [metric.name, metric.value]))
const visionFixture = await readFile(new URL('./fixtures/affect-vision.mjs', import.meta.url), 'utf8')
await page.route('**/assets/vision_bundle-*.js', route => route.fulfill({ contentType: 'application/javascript', body: visionFixture }))
await page.addInitScript(() => {
  const nativeGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  const nativeWorklet = window.AudioWorkletNode
  // Keep the real capture lifecycle but prevent Chromium's fake mic audio from
  // mixing into the deterministic worklet messages below.
  AudioContext.prototype.createMediaStreamSource = function () { return this.createGain() }
  const synth = window.speechSynthesis
  synth.getVoices = () => [{ lang: 'en-US', localService: true }]
  // Stub the browser voice itself so the test can control playback duration.
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  synth.speak = utterance => { window.affectFixture.utterance = utterance }
  synth.cancel = () => {}
  window.affectFixture = {
    face: true, faceReply: { probs: [0, 0, 0, 0, 0.9, 0.1, 0, 0], valence: 0.5, arousal: -0.5 },
    faceRequests: [], voiceRequests: [], audioNode: null, lock: null, statusCalls: 0,
    say({ hz = 200, amplitude = 0.025 } = {}) {
      const { port, context } = this.audioNode
      let noise = 1
      for (let frame = 0; frame < 60; frame += 1) {
        const samples = new Float32Array(512)
        if (frame < 43) {
          for (let i = 0; i < samples.length; i += 1) {
            noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0
            samples[i] = amplitude * (hz === null ? noise / 0x80000000 - 1 : Math.sin(2 * Math.PI * hz * (frame * 512 + i) / 16000))
          }
        }
        port.onmessage({ data: { time: context.currentTime, samples } })
      }
    },
  }
  window.AudioWorkletNode = class extends nativeWorklet {
    constructor(context, name, options) {
      super(context, name, options)
      if (name === 'stillvoice-audio-frames') window.affectFixture.audioNode = this
    }
  }
  window.inputCaptures = []
  window.failNextAudio = false
  window.deferNextAudio = false
  window.resolveDeferredAudio = null
  navigator.mediaDevices.getUserMedia = async constraints => {
    if (constraints.audio && window.failNextAudio) {
      window.failNextAudio = false
      throw new DOMException('Permission denied for test.', 'NotAllowedError')
    }
    if (constraints.audio && window.deferNextAudio) {
      window.deferNextAudio = false
      return new Promise((resolve, reject) => {
        window.resolveDeferredAudio = () => nativeGetUserMedia(constraints).then(stream => {
          window.inputCaptures.push({ constraints, stream })
          window.resolveDeferredAudio = null
          resolve(stream)
        }, reject)
      })
    }
    let stream
    if (constraints.video) {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const context = canvas.getContext('2d')
      const draw = () => {
        context.fillStyle = '#888'
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
      draw()
      stream = canvas.captureStream(24)
      const timer = setInterval(draw, 40)
      const track = stream.getVideoTracks()[0]
      const stop = track.stop.bind(track)
      track.stop = () => { clearInterval(timer); stop() }
    } else stream = await nativeGetUserMedia(constraints)
    window.inputCaptures.push({ constraints, stream })
    return stream
  }
  globalThis.stillvoiceDesktop = {
    privateCheckInAvailable: async () => true,
    affectStatus: async () => ({
      rppg: false, fer: ++window.affectFixture.statusCalls > 1, voice: true, vad: true,
    }),
    affectPrepare: async () => ({ unavailable: true }),
    affectStop: async () => {},
    affectReset: async () => ({ ready: true }),
    affectInferFace: () => {
      const fixture = window.affectFixture
      return fixture.faceReply ? Promise.resolve(fixture.faceReply) : new Promise(resolve => fixture.faceRequests.push(resolve))
    },
    affectInferVoice: () => new Promise(resolve => window.affectFixture.voiceRequests.push(resolve)),
    onFocusLock: callback => {
      window.affectFixture.lock = callback
      return () => { window.affectFixture.lock = null }
    },
  }
})
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.goto(origin, { waitUntil: 'commit' })
await page.locator('#startup').getByRole('button', { name: 'Skip check-in', exact: true }).click()
await page.getByRole('navigation', { name: 'Taskbar', exact: true }).waitFor()
await page.getByRole('button', { name: 'Start', exact: true }).click()
const menu = page.getByRole('region', { name: 'Start menu', exact: true })
await menu.getByRole('button', { name: 'All apps', exact: true }).click()
await menu.getByRole('button', { name: 'Affect Check', exact: true }).click()
const affect = page.getByRole('region', { name: 'Affect Check window', exact: true })
await affect.getByRole('heading', { name: 'Affect Check', exact: true }).waitFor()
await affect.getByText('not a medical check', { exact: false }).waitFor()
const details = affect.getByRole('button', { name: /expression scores and signal details/ })
const signals = affect.getByRole('region', { name: 'Emotion signals', exact: true })
assert.equal(await details.getAttribute('aria-expanded'), 'false')
assert.equal(await signals.count(), 0)
await details.focus()
await details.press('Enter')
await signals.waitFor()
const liveInputs = affect.getByRole('region', { name: 'Live inputs', exact: true })
await liveInputs.getByRole('heading', { name: 'Live inputs', exact: true }).waitFor()
const retryModel = liveInputs.getByRole('button', { name: 'Retry expression model', exact: true })
await retryModel.waitFor()
await retryModel.click()
await retryModel.waitFor({ state: 'detached' })
assert.equal(await page.evaluate(() => window.affectFixture.statusCalls), 2)
assert.equal(await page.evaluate(() => window.inputCaptures.length), 0, 'checking the local model does not start camera or microphone capture')
assert.equal(await page.evaluate(() => window.inputCaptures.length), 0, 'device selection and opening the panel do not start capture')
const devices = await page.evaluate(() => navigator.mediaDevices.enumerateDevices())
const cameraId = devices.find(device => device.kind === 'videoinput')?.deviceId
const microphoneId = devices.find(device => device.kind === 'audioinput' && device.deviceId !== 'default')?.deviceId
if (cameraId) {
  await liveInputs.getByLabel('Camera source').selectOption(cameraId)
}
if (microphoneId) {
  await liveInputs.getByLabel('Microphone source').selectOption(microphoneId)
}
assert.equal(await page.evaluate(() => window.inputCaptures.length), 0, 'selecting shared devices while off does not request capture')
await liveInputs.getByRole('button', { name: 'Show preview', exact: true }).click()
await liveInputs.getByText('Camera connected', { exact: false }).waitFor({ timeout: 15000 })
await page.waitForFunction(() => document.querySelector('.affect-camera-preview video')?.videoWidth > 0, { timeout: 15000 })
assert.equal(await page.evaluate(() => window.inputCaptures.length), 1, 'preview opens one shared camera stream')
assert.equal(await page.evaluate(() => window.inputCaptures[0].constraints.audio), false)
await page.waitForTimeout(1000)
const previewOnStart = await readRendererMetrics()
await page.waitForTimeout(1200)
const previewOnEnd = await readRendererMetrics()
const meshToggle = liveInputs.getByRole('button', { name: 'Hide face mesh', exact: true })
await meshToggle.click()
assert.equal(await liveInputs.getByRole('button', { name: 'Show face mesh', exact: true }).getAttribute('aria-pressed'), 'false')
await liveInputs.getByRole('button', { name: 'Show face mesh', exact: true }).click()
await affect.getByRole('button', { name: 'Typing rhythm Off', exact: true }).click()
await affect.getByRole('button', { name: 'Typing rhythm On', exact: true }).waitFor()
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).click()
await liveInputs.getByText('Live', { exact: true }).waitFor({ timeout: 15000 })
const voiceQuality = affect.getByRole('progressbar', { name: 'Voice tone signal quality', exact: true })
assert.equal(await voiceQuality.getAttribute('aria-valuenow'), null, 'input level is live before there is speech quality to report')
const micLevel = liveInputs.getByRole('meter', { name: 'Microphone input level', exact: true })
assert.notEqual(await micLevel.getAttribute('aria-valuenow'), null, 'live microphone level is reported separately')
assert.equal(await page.evaluate(() => window.inputCaptures.length), 2, 'voice tone opens one microphone stream')
if (microphoneId) {
  const microphonePicker = liveInputs.getByLabel('Microphone source')
  await microphonePicker.selectOption('')
  await page.waitForFunction(() => window.inputCaptures.length === 3 &&
    window.inputCaptures[1].stream.getAudioTracks().every(track => track.readyState === 'ended'), { timeout: 15000 })
  await liveInputs.getByText('Live', { exact: true }).waitFor({ timeout: 15000 })
}
await page.getByRole('button', { name: 'Quick settings', exact: true }).click()
await page.getByRole('button', { name: 'Stop microphone', exact: true }).click()
await page.getByRole('button', { name: 'Quick settings', exact: true }).click()
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).waitFor()
assert.equal(await page.evaluate(() => window.inputCaptures.at(-1).stream.getAudioTracks().every(track => track.readyState === 'ended')), true)
const capturesBeforeDenial = await page.evaluate(() => window.inputCaptures.length)
await page.evaluate(() => { window.failNextAudio = true })
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).click()
await liveInputs.locator('.affect-mic-level').getByText('Unavailable', { exact: true }).waitFor()
assert.equal(await page.evaluate(() => window.inputCaptures.length), capturesBeforeDenial, 'permission denial leaves no microphone stream')
assert.equal(await liveInputs.getByLabel('Microphone source').isDisabled(), false, 'denial releases microphone ownership')
await affect.getByRole('button', { name: 'Voice tone On', exact: true }).click()
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).waitFor()
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).click()
await affect.getByRole('button', { name: 'Voice tone On', exact: true }).waitFor()
await liveInputs.getByText('Live', { exact: true }).waitFor({ timeout: 15000 })
await page.evaluate(() => window.inputCaptures.at(-1).stream.getAudioTracks()[0].dispatchEvent(new Event('ended')))
await liveInputs.locator('.affect-mic-level').getByText('Unavailable', { exact: true }).waitFor()
assert.equal(await page.evaluate(() => window.inputCaptures.at(-1).stream.getAudioTracks().every(track => track.readyState === 'ended')), true,
  'disconnect ends the stream and releases capture')
await affect.getByRole('button', { name: 'Voice tone On', exact: true }).click()
await page.evaluate(() => { window.deferNextAudio = true })
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).click()
await liveInputs.getByText('Starting', { exact: true }).waitFor()
await affect.getByRole('button', { name: 'Voice tone On', exact: true }).click()
await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).waitFor()
await page.evaluate(() => window.resolveDeferredAudio())
await page.waitForFunction(() => window.inputCaptures.at(-1)?.stream.getAudioTracks().every(track => track.readyState === 'ended'))
assert.equal(await liveInputs.getByLabel('Microphone source').isDisabled(), false, 'canceling a pending request releases microphone ownership')
await liveInputs.getByRole('button', { name: 'Hide preview', exact: true }).click()
await liveInputs.locator('.affect-device-state').getByText('Camera off', { exact: true }).waitFor()
assert.equal(await page.evaluate(() => window.inputCaptures[0].stream.getVideoTracks().every(track => track.readyState === 'ended')), true)
await page.waitForTimeout(1000)
const previewOffStart = await readRendererMetrics()
await page.waitForTimeout(1200)
const previewOffEnd = await readRendererMetrics()
console.log(`Renderer preview profile: on task ${(previewOnEnd.TaskDuration - previewOnStart.TaskDuration).toFixed(3)}s / heap ${(previewOnEnd.JSHeapUsedSize / 1048576).toFixed(1)} MiB; off task ${(previewOffEnd.TaskDuration - previewOffStart.TaskDuration).toFixed(3)}s / heap ${(previewOffEnd.JSHeapUsedSize / 1048576).toFixed(1)} MiB.`)
await liveInputs.getByRole('button', { name: 'Show preview', exact: true }).click()
await liveInputs.getByText('Camera connected', { exact: false }).waitFor({ timeout: 15000 })
await page.waitForFunction(() => document.querySelector('.affect-camera-preview video')?.videoWidth > 0, { timeout: 15000 })
await affect.getByRole('button', { name: 'Show taskbar status', exact: true }).click()
await page.getByRole('button', { name: 'Open Affect Check', exact: true }).waitFor()
await affect.getByRole('button', { name: 'Face and eyes Off', exact: true }).click()
const scoreMeters = signals.getByRole('meter', { name: /Expression match/ })
const happyMatch = signals.getByRole('meter', { name: 'Happiness · Expression match', exact: true })
await happyMatch.waitFor({ timeout: 10000 })
await liveInputs.getByText('Leading facial-expression match.', { exact: true }).waitFor()
assert.equal(await scoreMeters.count(), 8)
assert.equal(await happyMatch.getAttribute('aria-valuenow'), '90')
assert.equal(await signals.getByRole('meter', { name: 'Fear · Expression match', exact: true }).getAttribute('aria-valuenow'), '0')
await details.click()
assert.equal(await scoreMeters.count(), 0)
await details.click()
await happyMatch.waitFor()

await page.evaluate(() => { window.affectFixture.faceReply = null })
await page.waitForFunction(() => window.affectFixture.faceRequests.length === 1)
if (cameraId) {
  const captures = await page.evaluate(() => window.inputCaptures.length)
  await liveInputs.getByLabel('Camera source').selectOption('')
  await page.waitForFunction(before => window.inputCaptures.length > before && window.affectFixture.faceRequests.length >= 2, captures)
  await page.evaluate(() => window.affectFixture.faceRequests.shift()({ probs: [0, 0, 0, 0, 0, 0, 0, 1], valence: 1, arousal: 1 }))
  await page.waitForTimeout(1200)
  assert.equal(await scoreMeters.count(), 0, 'a previous camera cannot repopulate current scores')
}
await page.evaluate(() => {
  const fixture = window.affectFixture
  fixture.faceReply = { probs: [0, 0, 0, 0, 0.53, 0.47, 0, 0] }
  for (const resolve of fixture.faceRequests.splice(0)) resolve(fixture.faceReply)
})
await liveInputs.getByText('No clear expression', { exact: true }).waitFor()
assert.equal(await scoreMeters.count(), 8, 'an ambiguous expression still shows all scores in details')
await page.evaluate(() => { window.affectFixture.faceReply = null })
await page.waitForFunction(() => window.affectFixture.faceRequests.length > 0)
await page.evaluate(() => { window.affectFixture.face = false })
await liveInputs.getByText('Waiting for a clear face signal', { exact: true }).waitFor()
await page.evaluate(() => window.affectFixture.faceRequests.shift()({ probs: [0, 0, 0, 0, 0, 0, 0, 1] }))
await page.waitForTimeout(1100)
assert.equal(await scoreMeters.count(), 0, 'a result after tracking loss cannot repopulate the scores')
await affect.getByRole('button', { name: 'Face and eyes On', exact: true }).click()

await affect.getByRole('button', { name: 'Voice tone Off', exact: true }).click()
await liveInputs.getByText('Live', { exact: true }).waitFor()
async function phrase(reply, audio = {}) {
  await page.evaluate(audio => window.affectFixture.say(audio), audio)
  await page.waitForFunction(() => window.affectFixture.voiceRequests.length === 1)
  if (reply) await page.evaluate(result => window.affectFixture.voiceRequests.shift()(result), reply)
}
await phrase(null, { hz: null, amplitude: 0.005 })
await liveInputs.getByText('Checking speech', { exact: true }).waitFor()
await page.evaluate(() => window.affectFixture.voiceRequests.shift()({ hasSpeech: true, emotion: '<|EMO_UNKNOWN|>' }))
await liveInputs.getByText('Pitch could not be measured in this sample.', { exact: true }).waitFor()
await liveInputs.getByText('No clear voice tone', { exact: true }).waitFor()
const pitch = liveInputs.locator('.affect-voice-pitch')
const voiceMatch = liveInputs.getByText('Voice tone match, without a model score.', { exact: true })
await phrase({ hasSpeech: true, emotion: 'happy' }, { hz: 58, amplitude: 0.004 })
await pitch.locator('strong').waitFor({ timeout: 5000 })
assert.match(await pitch.textContent(), /58 Hz/)
assert.equal(await voiceMatch.count(), 0, 'one usable sample is not enough')
await phrase({ hasSpeech: true, emotion: 'happy' }, { hz: 520, amplitude: 0.004 })
await voiceMatch.waitFor()
assert.match(await pitch.textContent(), /52[01] Hz/)
const voiceCount = () => page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem('stillvoice.affect.v1'))
  return Object.values(state.baseline.buckets).reduce((sum, bucket) => sum + (bucket['vocalArousal:v3']?.count ?? 0), 0)
})
await affect.getByRole('button', { name: 'Hide taskbar status', exact: true }).click()
const learned = await voiceCount()
assert.equal(learned, 2, 'two distinct speech segments were learned')
await page.waitForTimeout(2200)
await affect.getByRole('button', { name: 'Show taskbar status', exact: true }).click()
assert.equal(await voiceCount(), learned, 'the baseline does not count the same segment again')
await phrase({ hasSpeech: false, emotion: 'happy' })
await affect.getByRole('region', { name: 'Signal quality', exact: true }).getByText('No speech in this moment.').waitFor()
assert.equal(await voiceMatch.count(), 0)
assert.equal(await pitch.count(), 0, 'non-speech clears the previous pitch')
await phrase()
await page.evaluate(() => window.affectFixture.lock(true))
await liveInputs.getByText('Return to this window or exit Focus Lock to resume sensing.', { exact: true }).waitFor()
assert.equal(await page.getByRole('button', { name: 'Open Affect Check', exact: true }).count(), 0)
await page.evaluate(() => window.affectFixture.voiceRequests.shift()({ hasSpeech: true, emotion: 'happy' }))
await page.evaluate(() => window.affectFixture.lock(false))
await liveInputs.getByText('Live', { exact: true }).waitFor()
await phrase({ hasSpeech: true, emotion: 'happy' })
await liveInputs.getByText('No clear voice tone', { exact: true }).waitFor()
assert.equal(await voiceMatch.count(), 0, 'a result from before suspension cannot establish new agreement')
await page.evaluate(() => {
  window.affectFixture.face = true
  window.affectFixture.faceReply = { probs: [0, 0, 0, 0, 0, 1, 0, 0] }
})
await affect.getByRole('button', { name: 'Face and eyes Off', exact: true }).click()
const combined = liveInputs.getByRole('region', { name: 'Face and voice result', exact: true })
await combined.getByText('Face cue only: Neutral', { exact: true }).waitFor()
await page.waitForTimeout(500)
await phrase({ hasSpeech: true, emotion: '<|NEUTRAL|>' })
await combined.getByText('Face and voice agree: Neutral', { exact: true }).waitFor()
await phrase({ hasSpeech: true, emotion: '<|EMO_UNKNOWN|>' })
await combined.getByText('Speech was detected, but the voice tone was unclear.', { exact: true }).waitFor()
await combined.getByText('Pitch stayed mostly steady across the phrase.', { exact: true }).waitFor()
await page.evaluate(() => { window.affectFixture.faceReply = { probs: [0, 0, 0, 0, 0.53, 0.47, 0, 0] } })
await liveInputs.getByText('No clear expression', { exact: true }).waitFor()
await page.waitForTimeout(1400)
await phrase({ hasSpeech: true, emotion: '<|NEUTRAL|>' })
await liveInputs.getByText('One tone cue detected. A second phrase can confirm it.', { exact: true }).waitFor()
const tieBreak = combined.getByText('Voice helped clarify the face cue: Neutral', { exact: true })
assert.equal(await tieBreak.count(), 0, 'one voice clip does not resolve a facial tie')
await phrase({ hasSpeech: true, emotion: '<|NEUTRAL|>' })
await tieBreak.waitFor()
await liveInputs.getByText('No clear expression', { exact: true }).waitFor()
assert.ok(Number(await affect.getByRole('meter', { name: 'Happiness · Expression match' }).getAttribute('aria-valuenow')) >
  Number(await affect.getByRole('meter', { name: 'Neutral · Expression match' }).getAttribute('aria-valuenow')),
  'voice assistance does not rewrite the face-only scores')
await page.evaluate(() => { window.affectFixture.faceReply = { probs: [0, 0, 0, 0, 0, 1, 0, 0] } })
await liveInputs.locator('.affect-summary-row').first().getByText('Neutral', { exact: true }).waitFor()
await page.waitForTimeout(500)
await phrase({ hasSpeech: true, emotion: '<|SAD|>' })
await phrase({ hasSpeech: true, emotion: '<|SAD|>' })
await combined.getByText('Face and voice differ', { exact: true }).waitFor()
const readbackTrack = await page.evaluate(() => window.inputCaptures.findLastIndex(({ constraints }) => constraints.audio))
await combined.getByRole('button', { name: 'Read result aloud' }).click()
await combined.getByRole('button', { name: 'Stop reading' }).waitFor()
assert.match(await page.evaluate(() => window.affectFixture.utterance.text), /^Face and voice differ\..*Neutral.*Sad/)
await page.waitForFunction(index => window.inputCaptures[index].stream.getAudioTracks().every(track => track.readyState === 'ended'), readbackTrack)
assert.equal(await combined.getByText('Face and voice differ', { exact: true }).count(), 1, 'the spoken result stays visible during playback')
await page.evaluate(() => window.affectFixture.utterance.onend())
await combined.getByText('Finished reading.', { exact: true }).waitFor()
await liveInputs.getByText('Live', { exact: true }).waitFor()
assert.equal(await combined.getByText('Face and voice differ', { exact: true }).count(), 0, 'readback does not restore stale voice results')
await affect.getByRole('button', { name: 'Voice tone On', exact: true }).click()
await affect.getByRole('button', { name: 'Face and eyes On', exact: true }).click()
const showPreview = liveInputs.getByRole('button', { name: 'Show preview', exact: true })
if (await showPreview.count()) await showPreview.click()
await liveInputs.getByText('Camera connected', { exact: false }).waitFor()
const previewTrackIndex = await page.evaluate(() => window.inputCaptures.findLastIndex(({ constraints }) => constraints.video))
await affect.getByRole('button', { name: 'Open StillVoice', exact: true }).click()
await page.getByRole('region', { name: 'StillVoice window', exact: true }).getByRole('heading', { name: 'Take a breath.', exact: true }).waitFor()
assert.equal(await page.evaluate(index => window.inputCaptures[index].stream.getVideoTracks().every(track => track.readyState === 'ended'), previewTrackIndex),
  true, 'preview-only capture stops when Affect Check closes')
await page.getByRole('button', { name: 'Start', exact: true }).click()
await page.getByRole('region', { name: 'Start menu', exact: true }).getByRole('button', { name: 'All apps', exact: true }).click()
await page.getByRole('region', { name: 'Start menu', exact: true }).getByRole('button', { name: 'Write', exact: true }).click()
const write = page.getByRole('region', { name: 'Write window', exact: true })
await write.getByRole('button', { name: 'Check in now', exact: true }).click()
await write.getByText('uses no camera or microphone', { exact: false }).waitFor()
assert.equal(errors.length, 0, errors.join('\n'))
await browser.close()
server.close()
console.log('Affect Check opens beside the manual private check-in.')
