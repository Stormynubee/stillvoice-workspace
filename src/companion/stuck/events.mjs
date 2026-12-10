import { stuckEvent } from './detector.mjs';

export function emitStuck(type, app, ref) {
  if (typeof dispatchEvent !== 'function') return null;
  const detail = stuckEvent({ type, t: Date.now(), app: app || 'workspace', ...(ref ? { ref: String(ref) } : {}) });
  if (!detail) return null;
  dispatchEvent(new CustomEvent('stillvoice:stuck-event', { detail }));
  return detail;
}
