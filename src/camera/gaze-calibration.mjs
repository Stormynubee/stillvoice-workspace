const point = (x, y) => Object.freeze({ x, y })
export const GAZE_TARGETS = Object.freeze([
  point(.5, .5), point(.13, .15), point(.5, .15), point(.87, .15), point(.87, .5),
  point(.87, .85), point(.5, .85), point(.13, .85), point(.13, .5),
])
export const GAZE_CHECKS = Object.freeze([point(.31, .32), point(.69, .32), point(.69, .68), point(.31, .68)])
export const GAZE_DRIFT_LIMIT = .12

const FEATURE_COUNT = 4
const COEFFICIENT_COUNT = FEATURE_COUNT + 1
const validVector = (values, n) => Array.isArray(values) && values.length === n && values.every(Number.isFinite)
const quantile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)]

export function representativeGaze(frames) {
  if (!frames || frames.length < 5 || frames.some(frame => !validVector(frame, FEATURE_COUNT))) return null
  const axes = frames[0].map((_, axis) => frames.map(frame => frame[axis]))
  if (axes.some(axis => quantile(axis, .8) - quantile(axis, .2) > .09)) return null
  return axes.map(axis => quantile(axis, .5))
}

function solve(matrix, output) {
  const augmented = matrix.map((row, index) => [...row, output[index]])
  const n = matrix.length
  for (let column = 0; column < n; column++) {
    let pivot = column
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row
    }
    if (Math.abs(augmented[pivot][column]) < 1e-8) return null
    const swapped = augmented[column]
    augmented[column] = augmented[pivot]
    augmented[pivot] = swapped
    const magnitude = augmented[column][column]
    augmented[column] = augmented[column].map(value => value / magnitude)
    for (let row = 0; row < n; row++) {
      if (row === column) continue
      const factor = augmented[row][column]
      augmented[row] = augmented[row].map((value, index) => value - factor * augmented[column][index])
    }
  }
  return augmented.map(row => row[n])
}

const parameters = (vector, model) => [1, ...vector.map((value, i) => (value - model.mean[i]) / model.scale[i])]
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0)

export function validGazeProfile(model) {
  return Boolean(model && validVector(model.mean, FEATURE_COUNT) && validVector(model.scale, FEATURE_COUNT)
    && model.scale.every(value => value >= .014 && value <= 1)
    && validVector(model.x, COEFFICIENT_COUNT) && validVector(model.y, COEFFICIENT_COUNT)
    && Number.isFinite(model.maxError) && model.maxError >= 0 && model.maxError <= .13
    && Number.isFinite(model.rmsError) && model.rmsError >= 0 && model.rmsError <= .085)
}

export function keepGazeProfile(existing, candidate) {
  if (validGazeProfile(candidate)) return candidate
  return validGazeProfile(existing) ? existing : null
}

export function projectGaze(model, features) {
  if (!model || !validVector(features, FEATURE_COUNT)) return null
  const row = parameters(features, model)
  const x = dot(row, model.x)
  const y = dot(row, model.y)
  if (![x, y].every(Number.isFinite)) return null
  return { x, y }
}

export function fitGaze(fitting, checks) {
  if (fitting.length !== GAZE_TARGETS.length || checks.length !== GAZE_CHECKS.length) return null
  const training = fitting.map(entry => representativeGaze(entry.frames))
  const withheld = checks.map(entry => representativeGaze(entry.frames))
  if (training.some(row => !row) || withheld.some(row => !row)) return null
  if (checks.some(({ point: a }) => fitting.some(({ point: b }) => a.x === b.x && a.y === b.y))) return null
  const mean = training[0].map((_, axis) => training.reduce((sum, row) => sum + row[axis], 0) / training.length)
  const scale = mean.map((value, axis) => Math.max(.015, Math.sqrt(
    training.reduce((sum, row) => sum + (row[axis] - value) ** 2, 0) / training.length,
  )))
  const model = { mean, scale }
  const rows = training.map(row => parameters(row, model))
  const penalty = [0, .06, .06, .65, .65]
  const normal = penalty.map((ridge, i) => penalty.map((_, j) =>
    rows.reduce((sum, row) => sum + row[i] * row[j], 0) + (i === j ? ridge : 0),
  ))
  for (const axis of ['x', 'y']) {
    const output = rows[0].map((_, i) => rows.reduce((sum, row, j) => sum + row[i] * fitting[j].point[axis], 0))
    model[axis] = solve(normal, output)
    if (!model[axis]) return null
  }
  const errors = withheld.map((features, i) => {
    const estimate = projectGaze(model, features)
    return estimate ? Math.hypot(estimate.x - checks[i].point.x, estimate.y - checks[i].point.y) : Infinity
  })
  model.maxError = Math.max(...errors)
  model.rmsError = Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0) / errors.length)
  return validGazeProfile(model) ? model : null
}

export function gazeCalibrationKey({
  deviceId, videoWidth, videoHeight, width, height, screenX, screenY, screenWidth, screenHeight, scale, mirror,
}) {
  return JSON.stringify([deviceId, videoWidth, videoHeight, width, height, screenX, screenY, screenWidth, screenHeight, scale, mirror])
}
