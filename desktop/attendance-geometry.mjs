export const FACE_TEMPLATE = Object.freeze([
  [38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041],
]);
export const MATCH_COSINE = 0.363;
export const RECALL_MARGIN = 0.08;

export function recallStudent(candidates) {
  const ranked = [...(candidates ?? [])].filter(item => Number.isFinite(item?.score))
    .sort((left, right) => right.score - left.score);
  const [best, second] = ranked;
  if (!best || best.score < MATCH_COSINE) return null;
  if (second && best.score - second.score < RECALL_MARGIN) return null;
  return { id: best.id, name: best.name, roll: best.roll };
}
export const DETECT_SCORE = 0.7;
export const MIN_FACE_FRACTION = 0.12;

export function cosine(left, right) {
  if (!left || !right || left.length !== right.length || !left.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  const scale = Math.sqrt(leftNorm * rightNorm);
  return scale ? dot / scale : 0;
}

export function normalizeVector(values) {
  let norm = 0;
  for (const value of values) norm += value * value;
  norm = Math.sqrt(norm);
  if (!norm) return null;
  return Float32Array.from(values, value => value / norm);
}

export function meanTemplate(vectors) {
  if (!vectors?.length) return null;
  const length = vectors[0].length;
  const sum = new Float32Array(length);
  for (const vector of vectors) {
    const normal = normalizeVector(vector);
    if (!normal || normal.length !== length) return null;
    for (let index = 0; index < length; index += 1) sum[index] += normal[index];
  }
  return normalizeVector(sum);
}

export function fitSimilarity(source, destination) {
  const count = source.length;
  if (count < 2 || count !== destination.length) return null;
  let sx = 0; let sy = 0; let dx = 0; let dy = 0;
  for (let index = 0; index < count; index += 1) {
    sx += source[index][0]; sy += source[index][1];
    dx += destination[index][0]; dy += destination[index][1];
  }
  sx /= count; sy /= count; dx /= count; dy /= count;
  let scatter = 0; let parallel = 0; let perpendicular = 0;
  for (let index = 0; index < count; index += 1) {
    const x = source[index][0] - sx;
    const y = source[index][1] - sy;
    const u = destination[index][0] - dx;
    const v = destination[index][1] - dy;
    scatter += x * x + y * y;
    parallel += x * u + y * v;
    perpendicular += x * v - y * u;
  }
  if (scatter < 1e-6) return null;
  const p = parallel / scatter;
  const q = perpendicular / scatter;
  return { p, q, tx: dx - (p * sx - q * sy), ty: dy - (q * sx + p * sy) };
}

function sample(rgba, width, height, x, y) {
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return [0, 0, 0];
  const left = Math.floor(x);
  const top = Math.floor(y);
  const right = Math.min(left + 1, width - 1);
  const bottom = Math.min(top + 1, height - 1);
  const fx = x - left;
  const fy = y - top;
  const pixel = (px, py) => {
    const offset = (py * width + px) * 4;
    return [rgba[offset], rgba[offset + 1], rgba[offset + 2]];
  };
  const a = pixel(left, top); const b = pixel(right, top);
  const c = pixel(left, bottom); const d = pixel(right, bottom);
  return [0, 1, 2].map(channel => (a[channel] * (1 - fx) + b[channel] * fx) * (1 - fy)
    + (c[channel] * (1 - fx) + d[channel] * fx) * fy);
}

export function warpFace(rgba, width, height, landmarks) {
  const map = fitSimilarity(landmarks, FACE_TEMPLATE);
  if (!map) return null;
  const scale = map.p * map.p + map.q * map.q;
  if (scale < 1e-8) return null;
  const output = new Float32Array(3 * 112 * 112);
  for (let y = 0; y < 112; y += 1) {
    for (let x = 0; x < 112; x += 1) {
      const u = x - map.tx;
      const v = y - map.ty;
      const [red, green, blue] = sample(rgba, width, height, (map.p * u + map.q * v) / scale, (-map.q * u + map.p * v) / scale);
      const offset = y * 112 + x;
      output[offset] = red;
      output[112 * 112 + offset] = green;
      output[2 * 112 * 112 + offset] = blue;
    }
  }
  return output;
}

export function resizeBgr(rgba, width, height, target) {
  const output = new Float32Array(3 * target * target);
  for (let y = 0; y < target; y += 1) {
    const sourceY = Math.min(height - 1, Math.max(0, (y + 0.5) * height / target - 0.5));
    for (let x = 0; x < target; x += 1) {
      const sourceX = Math.min(width - 1, Math.max(0, (x + 0.5) * width / target - 0.5));
      const [red, green, blue] = sample(rgba, width, height, sourceX, sourceY);
      const offset = y * target + x;
      output[offset] = blue;
      output[target * target + offset] = green;
      output[2 * target * target + offset] = red;
    }
  }
  return output;
}

function feature(tensor) {
  const shape = tensor.dims.map(Number).filter((dim, index, dims) => dim !== 1 || index !== 0 || dims.length === 1);
  const data = tensor.data;
  const channels = shape.at(-1);
  if ((channels === 1 || channels === 4 || channels === 10) && data.length % channels === 0) {
    const count = data.length / channels;
    return { count, at: (index, channel) => data[index * channels + channel] };
  }
  if ((shape[0] === 1 || shape[0] === 4 || shape[0] === 10) && data.length % shape[0] === 0) {
    const count = data.length / shape[0];
    return { count, at: (index, channel) => data[channel * count + index] };
  }
  throw new Error('Unexpected face detector output.');
}

function intersection(left, right) {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  const width = Math.min(left.x + left.width, right.x + right.width) - x;
  const height = Math.min(left.y + left.height, right.y + right.height) - y;
  if (width <= 0 || height <= 0) return 0;
  const overlap = width * height;
  return overlap / (left.width * left.height + right.width * right.height - overlap);
}

export function nonMaximumSuppression(faces, threshold = 0.3, limit = 5) {
  const ranked = faces.filter(face => face.score >= DETECT_SCORE).sort((left, right) => right.score - left.score);
  const kept = [];
  for (const face of ranked) {
    if (kept.some(item => intersection(item, face) > threshold)) continue;
    kept.push(face);
    if (kept.length >= limit) break;
  }
  return kept;
}

export function decodeDetections(outputs, { width, height, target = 320, threshold = DETECT_SCORE } = {}) {
  const names = Object.fromEntries(outputs.map(output => [output.name, output]));
  const faces = [];
  for (const stride of [8, 16, 32]) {
    const cls = feature(names[`cls_${stride}`]);
    const objectness = feature(names[`obj_${stride}`]);
    const boxes = feature(names[`bbox_${stride}`]);
    const points = feature(names[`kps_${stride}`]);
    const columns = target / stride;
    const rows = target / stride;
    if (cls.count !== rows * columns || objectness.count !== cls.count) throw new Error('Unexpected detection grid.');
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;
        const score = Math.sqrt(Math.min(1, Math.max(0, cls.at(index, 0))) * Math.min(1, Math.max(0, objectness.at(index, 0))));
        if (score < threshold) continue;
        const centerX = (column + boxes.at(index, 0)) * stride;
        const centerY = (row + boxes.at(index, 1)) * stride;
        const boxWidth = Math.exp(boxes.at(index, 2)) * stride;
        const boxHeight = Math.exp(boxes.at(index, 3)) * stride;
        const scaleX = width / target;
        const scaleY = height / target;
        const landmarks = Array.from({ length: 5 }, (_, point) => [
          (points.at(index, point * 2) + column) * stride * scaleX,
          (points.at(index, point * 2 + 1) + row) * stride * scaleY,
        ]);
        faces.push({
          score, x: (centerX - boxWidth / 2) * scaleX, y: (centerY - boxHeight / 2) * scaleY,
          width: boxWidth * scaleX, height: boxHeight * scaleY, landmarks,
        });
      }
    }
  }
  return nonMaximumSuppression(faces);
}
