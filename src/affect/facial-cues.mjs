// MediaPipe blendshapes are scores, not a clinical reading. Left/right pairs cancel a still face.

const pairs = [
  ['browDownLeft', 'browDownRight'],
  ['browOuterUpLeft', 'browOuterUpRight'],
  ['eyeBlinkLeft', 'eyeBlinkRight'],
  ['eyeSquintLeft', 'eyeSquintRight'],
  ['cheekSquintLeft', 'cheekSquintRight'],
  ['noseSneerLeft', 'noseSneerRight'],
  ['mouthSmileLeft', 'mouthSmileRight'],
  ['mouthFrownLeft', 'mouthFrownRight'],
  ['mouthPressLeft', 'mouthPressRight'],
  ['mouthShrugLower', 'mouthShrugUpper'],
]

function blendMap(categories) {
  const scores = new Map()
  if (!Array.isArray(categories)) return scores
  for (const item of categories) {
    if (item && typeof item.categoryName === 'string' && Number.isFinite(item.score)) scores.set(item.categoryName, item.score)
  }
  return scores
}

function score(map, name) {
  const value = map.get(name)
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function poseOf(points) {
  const nose = points?.[1]
  const forehead = points?.[10]
  const chin = points?.[152]
  const left = points?.[234]
  const right = points?.[454]
  if (![nose, forehead, chin, left, right].every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))) return null
  const width = Math.max(0.04, Math.abs(right.x - left.x))
  const height = Math.max(0.04, Math.abs(chin.y - forehead.y))
  const yaw = ((nose.x - (left.x + right.x) / 2) / (width / 2)) * 45
  const pitch = ((nose.y - (forehead.y + chin.y) / 2) / (height / 2)) * 40
  const roll = Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI
  return { yaw, pitch, roll }
}

function motionOf(points, previous) {
  if (!previous) return 0
  const indexes = [1, 10, 152, 234, 454]
  let total = 0
  let count = 0
  for (const index of indexes) {
    const next = points?.[index]
    const prior = previous[index]
    if (!next || !prior) continue
    total += Math.hypot(next.x - prior.x, next.y - prior.y)
    count += 1
  }
  return count ? total / count : 0
}

export function createFacialTracker() {
  let previous = null
  let blinkStart = null
  const blinks = []
  const durations = []
  const gaze = []

  return {
    reset() {
      previous = null
      blinkStart = null
      blinks.length = 0
      durations.length = 0
      gaze.length = 0
    },
    update(frame) {
      const points = frame?.points
      const map = blendMap(frame?.blendshapes)
      const pose = poseOf(points)
      const motion = motionOf(points, previous)
      previous = points ?? previous
      const now = Number.isFinite(frame?.timestamp) ? frame.timestamp : 0
      const blink = Math.min(score(map, 'eyeBlinkLeft'), score(map, 'eyeBlinkRight'))
      if (blinkStart === null && blink > 0.55) blinkStart = now
      if (blinkStart !== null && blink < 0.3) {
        const duration = now - blinkStart
        blinkStart = null
        if (duration >= 40 && duration <= 700) {
          blinks.push(now)
          durations.push(duration)
        }
      }
      while (blinks.length && now - blinks[0] > 60_000) blinks.shift()
      while (durations.length > blinks.length) durations.shift()
      const lookX = score(map, 'eyeLookOutRight') + score(map, 'eyeLookInLeft') - score(map, 'eyeLookInRight') - score(map, 'eyeLookOutLeft')
      const lookY = score(map, 'eyeLookUpLeft') + score(map, 'eyeLookUpRight') - score(map, 'eyeLookDownLeft') - score(map, 'eyeLookDownRight')
      gaze.push({ time: now, x: lookX, y: lookY })
      while (gaze.length && now - gaze[0].time > 2_000) gaze.shift()
      let gazeDispersion = 0
      if (gaze.length > 2) {
        const mx = mean(gaze.map(item => item.x))
        const my = mean(gaze.map(item => item.y))
        gazeDispersion = Math.sqrt(mean(gaze.map(item => (item.x - mx) ** 2 + (item.y - my) ** 2)))
      }
      const au4 = (score(map, 'browDownLeft') + score(map, 'browDownRight')) / 2
      const smile = (score(map, 'mouthSmileLeft') + score(map, 'mouthSmileRight')) / 2
      const frown = (score(map, 'mouthFrownLeft') + score(map, 'mouthFrownRight')) / 2
      const jaw = Math.max(score(map, 'jawForward'), score(map, 'mouthClose') * score(map, 'mouthPressLeft'))
      let asymmetry = 0
      let compared = 0
      for (const [left, right] of pairs) {
        if (!map.has(left) || !map.has(right)) continue
        asymmetry += Math.abs(score(map, left) - score(map, right))
        compared += 1
      }
      asymmetry = compared ? asymmetry / compared : 0
      const areaRatio = Number.isFinite(frame?.areaRatio) ? frame.areaRatio : 0.12
      const luma = Number.isFinite(frame?.luma) ? frame.luma : null
      const detectorMs = Number.isFinite(frame?.detectorMs) ? frame.detectorMs : 0
      const reasons = []
      let sqi = 1
      if (!pose) {
        sqi = 0
        reasons.push('Both eyes and the face need to be in view.')
      } else if (Math.abs(pose.yaw) > 30 || Math.abs(pose.pitch) > 30) {
        sqi = 0
        reasons.push('Turn a little more toward the camera.')
      }
      if (areaRatio < 0.04) {
        sqi = 0
        reasons.push('Move a little closer to the camera.')
      }
      if (luma !== null && (luma < 35 || luma > 225)) {
        sqi = 0
        reasons.push('The light on your face is too dim or too bright.')
      }
      if (detectorMs > 250) {
        sqi = 0
        reasons.push('Tracking is too slow.')
      }
      if (sqi > 0 && motion > 0.045) sqi = 0
      else if (motion > 0.02) sqi *= 0.45
      const windowSec = blinks.length ? Math.max(1, Math.min(60, (now - blinks[0]) / 1000)) : 60
      return {
        sqi: Math.min(1, Math.max(0, sqi)),
        reason: reasons[0] ?? '',
        yaw: pose?.yaw ?? 0,
        pitch: pose?.pitch ?? 0,
        roll: pose?.roll ?? 0,
        au4,
        au1: score(map, 'browInnerUp'),
        au6: (score(map, 'cheekSquintLeft') + score(map, 'cheekSquintRight')) / 2,
        au12: smile,
        au15: frown,
        jaw,
        asymmetry,
        smile,
        frown,
        blinkRate: blinks.length / windowSec * 60,
        blinkDuration: durations.length ? mean(durations) : 0,
        gazeDispersion,
        motion,
        areaRatio,
        luma,
      }
    },
  }
}
