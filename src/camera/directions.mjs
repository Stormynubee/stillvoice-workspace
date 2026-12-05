const CENTER = .087;
const EDGE = .23;
const IDLE_MS = 300;
const HOLD_MS = 140;
const MAX_GAP_MS = 240;

export function createDirectionalGesture({ edge = EDGE, hold = HOLD_MS, only = '' } = {}) {
  let last = null;
  let centeredAt = null;
  let target = null;
  let since = null;
  let armed = false;

  function reset() {
    last = centeredAt = target = since = null;
    armed = false;
  }
  return {
    reset,
    update(point, time) {
      if (last !== null && (time < last || time - last > MAX_GAP_MS * 1.5)) reset();
      last = time;
      const x = point.x - .5;
      const y = point.y - .5;
      if (Math.abs(x) < CENTER && Math.abs(y) < CENTER) {
        centeredAt ??= time;
        if (time - centeredAt >= IDLE_MS) armed = true;
        target = since = null;
        return null;
      }
      centeredAt = null;
      if (!armed) return null;
      const horizontal = Math.abs(x) >= edge && Math.abs(x) > 1.4 * Math.abs(y);
      const vertical = Math.abs(y) >= edge && Math.abs(y) > 1.4 * Math.abs(x);
      const direction = horizontal ? (x < 0 ? 'left' : 'right') : vertical ? (y < 0 ? 'up' : 'down') : null;
      if (direction && only && direction !== only) {
        target = since = null;
        return null;
      }
      if (direction !== target) {
        target = direction;
        since = time;
      }
      if (!direction || time - since < hold) return null;
      armed = false;
      target = since = null;
      return direction;
    },
  };
}
