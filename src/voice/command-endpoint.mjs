const SAMPLES_PER_MS = 16;
const QUIET_MS = 480;
const MIN_ACTIVITY_MS = 160;
const MAX_FRAME_GAP_MS = 96;

function frameLevel(samples) {
  let sum = 0;
  let squares = 0;
  for (const value of samples) {
    sum += value;
    squares += value * value;
  }
  const mean = sum / samples.length;
  return Math.sqrt(Math.max(0, squares / samples.length - mean * mean));
}

// This only chooses when to end an explicitly opened recording. The recognizer
// and command router still decide whether the complete clip contains an action.
export function createCommandEndpoint() {
  let background = 0.003;
  let previousTime = null;
  let lastActivity = null;
  let activityMs = 0;
  let completed = false;

  return {
    push(samples, time) {
      if (completed) return false;
      if (previousTime !== null && (time <= previousTime || time - previousTime > MAX_FRAME_GAP_MS)) {
        activityMs = 0;
        lastActivity = null;
      }
      previousTime = time;
      const rms = frameLevel(samples);
      if (rms >= Math.max(0.009, background * 3)) {
        lastActivity = time;
        activityMs += samples.length / SAMPLES_PER_MS;
        return false;
      }

      background += (rms - background) * 0.025;
      if (lastActivity === null || time - lastActivity < QUIET_MS) return false;
      completed = activityMs >= MIN_ACTIVITY_MS;
      lastActivity = null;
      activityMs = 0;
      return completed;
    },
  };
}
