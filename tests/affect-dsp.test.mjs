import assert from 'node:assert/strict'
import test from 'node:test'
import { faceBounds, nchwImageNet, resampleSquare } from '../src/affect/frame-crops.mjs'
import { createFacialTracker } from '../src/affect/facial-cues.mjs'
import { analyzeBvp } from '../src/affect/rppg-dsp.mjs'
import { createTypingDynamics, keyKind } from '../src/affect/hci-dynamics.mjs'
import { createSpeechSegmenter, estimateF0, measureProsody, normalizeSpeechClip } from '../src/affect/voice-prosody.mjs'

function facePoints(yaw = 0) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }))
  points[1] = { x: 0.5 + yaw, y: 0.52 }
  points[10] = { x: 0.5, y: 0.32 }
  points[152] = { x: 0.5, y: 0.78 }
  points[234] = { x: 0.32, y: 0.5 }
  points[454] = { x: 0.68, y: 0.5 }
  return points
}

function pulse(bpm, seconds, { fps = 30, motion = 0, breath = 0 } = {}) {
  const period = 60 / bpm
  const records = []
  for (let index = 0; index < seconds * fps; index += 1) {
    const time = index / fps
    const phase = (time % period) / period
    const beat = Math.exp(-0.5 * ((phase - 0.12) / 0.04) ** 2)
    records.push({
      time: time * 1000,
      bvp: beat + breath * Math.sin(2 * Math.PI * 0.25 * time),
      motion,
      lumaDelta: 0,
    })
  }
  return records
}

test('face crop bounds and tensors stay numeric', () => {
  const points = facePoints()
  const bounds = faceBounds(points, 640, 480)
  assert.ok(bounds.areaRatio > 0.04 && bounds.size >= 8)
  const rgba = new Uint8ClampedArray(8 * 8 * 4).fill(0)
  for (let index = 0; index < 64; index += 1) rgba[index * 4] = 255
  const sampled = resampleSquare(rgba, 8, 8, { x: 0, y: 0, size: 8 }, 2)
  assert.ok(sampled.rgb[0] > 0.99 && sampled.rgb[1] === 0)
  const normalized = nchwImageNet(sampled.rgb, 2)
  assert.equal(normalized.length, 12)
  assert.ok(normalized[0] > 1)
})

test('facial cues gate turned faces and keep muscle asymmetry', () => {
  const tracker = createFacialTracker()
  const frontal = tracker.update({
    points: facePoints(0), timestamp: 1000, detectorMs: 20, areaRatio: 0.12, luma: 120,
    blendshapes: [
      { categoryName: 'browDownLeft', score: 0.8 }, { categoryName: 'browDownRight', score: 0.2 },
      { categoryName: 'mouthSmileLeft', score: 0.7 }, { categoryName: 'mouthSmileRight', score: 0.1 },
    ],
  })
  assert.ok(frontal.sqi > 0.5)
  assert.ok(frontal.au4 > 0.4)
  assert.ok(frontal.asymmetry > 0.2)
  const turned = tracker.update({
    points: facePoints(0.45), timestamp: 1100, detectorMs: 20, areaRatio: 0.12, luma: 120, blendshapes: [],
  })
  assert.equal(turned.sqi, 0)
  assert.match(turned.reason, /camera/i)
})

test('pulse rate is withheld until the signal is long and steady', () => {
  const steady = analyzeBvp(pulse(72, 35))
  assert.ok(steady.sqi >= 0.6, 'sqi ' + steady.sqi)
  assert.ok(Math.abs(steady.hr - 72) < 2, 'hr ' + steady.hr)
  assert.equal(steady.hrvReady, true)
  assert.ok(steady.rmssd < 40)
  const early = analyzeBvp(pulse(72, 12))
  assert.equal(early.hrvReady, false)
  assert.equal(early.rmssd, null)
  assert.ok(early.hr === null || Math.abs(early.hr - 72) < 2)
  const moving = analyzeBvp(pulse(72, 35, { motion: 0.2 }))
  assert.ok(moving.sqi < 0.6)
  assert.equal(moving.hr, null)
  assert.equal(moving.hrvReady, false)
})

test('prosody finds a sung pitch and ignores silence', () => {
  const rate = 16_000
  const tone = new Float32Array(rate)
  for (let index = 0; index < tone.length; index += 1) tone[index] = 0.4 * Math.sin(2 * Math.PI * 180 * index / rate)
  const prosody = measureProsody(tone, rate)
  assert.ok(Math.abs(prosody.f0 - 180) < 6, 'f0 ' + prosody.f0)
  assert.ok(prosody.jitter < 0.04)
  assert.ok(prosody.sqi >= 0.45)
  const wobble = new Float32Array(rate)
  for (let index = 0; index < wobble.length; index += 1) {
    const frequency = index < rate / 2 ? 140 : 220
    wobble[index] = 0.4 * Math.sin(2 * Math.PI * frequency * index / rate)
  }
  const rough = measureProsody(wobble, rate)
  assert.ok(rough.f0Std > prosody.f0Std + 5, 'spread ' + rough.f0Std + ' vs ' + prosody.f0Std)
  assert.equal(measureProsody(new Float32Array(rate), rate).sqi, 0)
  assert.ok(estimateF0(tone.subarray(0, 4000), rate).f0 > 100)
})

function sine(frequency, length, amplitude = 0.004) {
  return Float32Array.from({ length }, (_, index) => amplitude * Math.sin(2 * Math.PI * frequency * index / 16_000))
}

test('quiet low and high voices report pitch without octave errors', () => {
  for (const frequency of [50, 58, 180, 520, 650]) {
    const prosody = measureProsody(sine(frequency, 8000), 16_000)
    assert.ok(Number.isFinite(prosody.f0) && Math.abs(prosody.f0 - frequency) < 3, `${frequency} Hz read as ${prosody.f0}`)
  }
  for (const frequency of [45, 700]) {
    assert.equal(measureProsody(sine(frequency, 8000), 16_000).f0, null)
  }
})

test('pitch variation measures relative contour, not a speaker’s register or microphone gain', () => {
  const rate = 16_000
  for (const [base, gain] of [[85, 0.125], [280, 0.008]]) {
    let phase = 0
    const sweep = Float32Array.from({ length: 2 * rate }, (_, i) => {
      const hz = base * 2 ** (0.32 * Math.sin(2 * Math.PI * i / rate))
      phase += 2 * Math.PI * hz / rate
      return gain * Math.sin(phase)
    })
    assert.ok(measureProsody(sweep, rate).pitchSpan > 4)
    assert.ok(measureProsody(sine(base, rate, gain), rate).pitchSpan < 1)
  }
  assert.equal(measureProsody(sine(174, 5200), rate).pitchSpan, null)
})

test('short quiet bursts reach the voice model as one bounded clip', () => {
  const clips = []
  const segmenter = createSpeechSegmenter({ onSegment: clip => clips.push(clip) })
  const frame = sine(58, 512, 0.003)
  const silence = new Float32Array(frame.length)
  const feed = (samples, count) => { for (let i = 0; i < count; i += 1) segmenter.push(samples) }
  feed(silence, 16)
  feed(frame, 2)
  feed(silence, 16)
  assert.equal(clips.length, 0, 'silence and brief clicks do not submit clips')
  feed(frame, 5)
  feed(silence, 3)
  feed(frame, 5)
  assert.equal(clips.length, 0, 'a brief break within speech does not split it')
  feed(silence, 16)
  assert.equal(clips.length, 1)
  assert.ok(clips[0].length >= 4800 && clips[0].length <= 9600)
  const peak = samples => samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0)
  const originalPeak = peak(clips[0])
  const boosted = normalizeSpeechClip(clips[0])
  assert.ok(peak(boosted) > originalPeak && peak(boosted) <= originalPeak * 8 + 1e-8)
  assert.equal(peak(clips[0]), originalPeak, 'conditioning never changes the raw capture')
  assert.equal(normalizeSpeechClip(silence), silence)

  const sustained = sine(180, 64_512)
  for (let i = 0; i < sustained.length; i += 512) segmenter.push(sustained.subarray(i, i + 512))
  assert.equal(clips[1].length, 64_000, 'continuous speech fits the desktop IPC limit exactly')
})

test('typing rhythm keeps timings and drops characters', () => {
  const dynamics = createTypingDynamics()
  dynamics.setTask('write')
  for (let index = 0; index < 30; index += 1) {
    dynamics.noteDown(index * 200, 'KeyS', { text: 'secret' })
    dynamics.noteUp(index * 200 + 40, 'KeyS')
    if (index % 8 === 0) dynamics.noteDown(index * 200 + 20, 'Backspace')
  }
  const snapshot = dynamics.snapshot(30 * 200)
  assert.equal(JSON.stringify(snapshot).includes('secret'), false)
  assert.equal(JSON.stringify(snapshot).includes('KeyS'), false)
  assert.equal(snapshot.task, 'write')
  assert.ok(snapshot.sqi > 0)
  assert.ok(Math.abs(snapshot.itdMean - 200) < 30)
  assert.equal(snapshot.pointerJitter, null, 'typing does not manufacture pointer evidence')
  const idle = dynamics.snapshot(12_000)
  assert.equal(idle.sqi, 0)
  assert.equal(idle.typingErr, null, 'old typing cannot leave an active load cue')
  assert.equal(keyKind('Backspace'), 'backspace')
  assert.equal(keyKind('KeyA'), 'char')
})
