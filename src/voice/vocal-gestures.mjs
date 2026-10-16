const MIN_FLOOR = 0.018;
const PULSE = { min: 128, max: 480 };
const BREAK = { min: 128, max: 512 };
const SOUND = { min: 80, max: 380, tolerance: 0.20 };

function similarPitch(a, b) {
  return Math.abs(a - b) <= Math.max(a, b) * SOUND.tolerance;
}

export function describeVocalFrame(samples) {
  let sum = 0;
  let squares = 0;
  let difference = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i];
    squares += samples[i] ** 2;
    if (i) difference += (samples[i] - samples[i - 1]) ** 2;
  }
  const energy = Math.max(0, squares - sum * sum / samples.length);
  const rms = Math.sqrt(energy / samples.length);
  if (rms < 0.004 || difference > energy * 0.058) return { rms, pitch: null };

  // The worklet supplies 32 ms of 16 kHz PCM. Average to 4 kHz before
  // finding the first strong autocorrelation peak in the range of a hum.
  const mean = sum / samples.length;
  const reduced = new Float32Array(samples.length / 4);
  for (let i = 0; i < reduced.length; i++) {
    const j = i * 4;
    reduced[i] = (samples[j] + samples[j + 1] + samples[j + 2] + samples[j + 3]) / 4 - mean;
  }
  let older = 0;
  let previous = 0;
  for (let lag = 10; lag <= 51; lag++) {
    let product = 0;
    let left = 0;
    let right = 0;
    for (let i = lag; i < reduced.length; i++) {
      const a = reduced[i];
      const b = reduced[i - lag];
      product += a * b;
      left += a * a;
      right += b * b;
    }
    const score = product / Math.sqrt(left * right);
    const pitch = 4000 / (lag - 1);
    if (previous >= 0.84 && previous > older && previous >= score && pitch >= SOUND.min && pitch <= SOUND.max) {
      return { rms, pitch };
    }
    older = previous;
    previous = score;
  }
  return { rms, pitch: null };
}

export function calibrateVocalGesture(ambient, sample) {
  if (!ambient.length || !sample || sample.pitch < SOUND.min || sample.pitch > SOUND.max) return null;
  const sorted = [...ambient].sort((a, b) => a - b);
  const floor = Math.max(MIN_FLOOR, 4 * sorted[Math.floor(sorted.length * 0.75)], sample.rms * 0.26);
  return floor <= sample.rms * 0.7 ? { floor, pitch: sample.pitch } : null;
}

export function createVocalGesture({ floor = MIN_FLOOR, pitch } = {}) {
  let last = null;
  let quietSince = null;
  let pulse = null;
  let first = null;
  let ready = null;
  let uncertainFrame = false;
  let lockUntil = 0;

  function reset() {
    last = quietSince = pulse = first = ready = null;
    uncertainFrame = false;
  }

  return {
    reset,
    push(frame, time) {
      if (last !== null && (time - last > 96 || time <= last)) reset();
      last = time;
      const isQuiet = frame.rms < floor * 0.6;
      if (time < lockUntil) return null;

      if (isQuiet) {
        uncertainFrame = false;
        quietSince ??= time;
        if (pulse) {
          const duration = time - pulse.start;
          if (duration < PULSE.min || duration > PULSE.max || pulse.invalid) {
            first = ready = null;
          } else if (first && similarPitch(first.pitch, pulse.pitch)) {
            ready = { pitch: (first.pitch + pulse.pitch) / 2, rms: Math.min(first.rms, pulse.rms) };
            first = null;
          } else {
            first = { pitch: pulse.pitch, rms: pulse.rms, end: time };
          }
          pulse = null;
        }
        if (ready && time - quietSince >= BREAK.min) {
          const gesture = ready;
          reset();
          lockUntil = time + 650;
          return gesture;
        }
        return null;
      }

      const isHum = frame.rms >= floor && frame.pitch >= SOUND.min && frame.pitch <= SOUND.max &&
        (!pitch || similarPitch(pitch, frame.pitch));
      if (!isHum || ready) {
        // An unpitched frame can straddle the onset or end of a real hum.
        // Allow one short transition while requiring the rest to be stable.
        if (!ready && frame.pitch === null && (pulse || quietSince !== null) && !uncertainFrame) {
          uncertainFrame = true;
          return null;
        }
        reset();
        last = time;
        return null;
      }
      uncertainFrame = false;
      if (pulse) {
        if (!similarPitch(pulse.pitch, frame.pitch) || time - pulse.start >= PULSE.max) pulse.invalid = true;
      } else if (quietSince !== null && time - quietSince >= BREAK.min) {
        if (first && (time - first.end > BREAK.max || !similarPitch(first.pitch, frame.pitch))) first = null;
        pulse = { start: time, pitch: frame.pitch, rms: frame.rms, invalid: false };
      }
      quietSince = null;
      return null;
    },
  };
}
