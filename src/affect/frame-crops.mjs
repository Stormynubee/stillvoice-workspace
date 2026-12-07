// Face crops stay in memory long enough to build a numeric tensor. The pixels are not stored.

export function faceBounds(points, width, height, padding = 0.22) {
  if (!Array.isArray(points) || width < 8 || height < 8) return null
  let minX = 1
  let minY = 1
  let maxX = 0
  let maxY = 0
  let seen = 0
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    if (point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) continue
    seen += 1
    minX = Math.min(minX, point.x)
    maxX = Math.max(maxX, point.x)
    minY = Math.min(minY, point.y)
    maxY = Math.max(maxY, point.y)
  }
  if (seen < 8 || maxX <= minX || maxY <= minY) return null
  const boxW = (maxX - minX) * width
  const boxH = (maxY - minY) * height
  const areaRatio = (boxW * boxH) / (width * height)
  const side = Math.max(boxW, boxH) * (1 + padding)
  let size = Math.round(side)
  let x = Math.round(((minX + maxX) / 2) * width - size / 2)
  let y = Math.round(((minY + maxY) / 2) * height - size / 2)
  if (x < 0) x = 0
  if (y < 0) y = 0
  if (x + size > width) size = width - x
  if (y + size > height) size = height - y
  if (size < 8) return null
  return { x, y, size, areaRatio }
}

export function resampleSquare(rgba, width, height, bounds, size) {
  if (!rgba || bounds?.size < 8 || size < 2) return null
  const out = new Float32Array(size * size * 3)
  let luma = 0
  const pixels = size * size
  for (let y = 0; y < size; y += 1) {
    const sy = Math.min(height - 1, bounds.y + Math.floor(((y + 0.5) * bounds.size) / size))
    for (let x = 0; x < size; x += 1) {
      const sx = Math.min(width - 1, bounds.x + Math.floor(((x + 0.5) * bounds.size) / size))
      const index = (sy * width + sx) * 4
      const red = rgba[index] / 255
      const green = rgba[index + 1] / 255
      const blue = rgba[index + 2] / 255
      const offset = (y * size + x) * 3
      out[offset] = red
      out[offset + 1] = green
      out[offset + 2] = blue
      luma += 0.2126 * rgba[index] + 0.7152 * rgba[index + 1] + 0.0722 * rgba[index + 2]
    }
  }
  return { rgb: out, luma: luma / pixels }
}

const imageMean = [0.485, 0.456, 0.406]
const imageStd = [0.229, 0.224, 0.225]

export function nchwImageNet(rgb, size) {
  const count = size * size
  const out = new Float32Array(3 * count)
  for (let index = 0; index < count; index += 1) {
    out[index] = (rgb[index * 3] - imageMean[0]) / imageStd[0]
    out[count + index] = (rgb[index * 3 + 1] - imageMean[1]) / imageStd[1]
    out[count * 2 + index] = (rgb[index * 3 + 2] - imageMean[2]) / imageStd[2]
  }
  return out
}
