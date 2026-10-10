function finitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y)
}

// Local coordinates in an eyeline or face axis. Convert image-normalized x and y
// to the same units before measuring the projection or perpendicular offset.
function localPoint(value, a, b, aspect) {
  if (![value, a, b].every(finitePoint)) return null
  const dx = (b.x - a.x) * aspect
  const dy = b.y - a.y
  const span = dx * dx + dy * dy
  if (span < .0004) return null
  const x = (value.x - (a.x + b.x) / 2) * aspect
  const y = value.y - (a.y + b.y) / 2
  return { along: (x * dx + y * dy) / span, across: (-x * dy + y * dx) / span }
}

function inEye(point) {
  return point && Math.abs(point.along) <= .65 && Math.abs(point.across) <= .5
}

export function readFaceInput(points, categories, aspect) {
  const left = categories?.find(item => item.categoryName === 'eyeBlinkLeft')?.score
  const right = categories?.find(item => item.categoryName === 'eyeBlinkRight')?.score
  const eyes = [left, right].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ? { left, right } : null
  const rightIris = localPoint(points[468], points[33], points[133], aspect)
  const leftIris = localPoint(points[473], points[362], points[263], aspect)
  const horizontal = localPoint(points[1], points[234], points[454], aspect)
  const vertical = localPoint(points[1], points[10], points[152], aspect)
  if (!inEye(rightIris) || !inEye(leftIris) || !horizontal || !vertical) return { eyes, features: null }
  return {
    eyes,
    features: [
      (rightIris.along + leftIris.along) / 2, (rightIris.across + leftIris.across) / 2,
      horizontal.along, vertical.along,
    ],
  }
}
