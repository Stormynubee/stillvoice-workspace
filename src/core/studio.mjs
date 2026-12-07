import { publicHttps } from '../../server/workspace-input.mjs';
export { commandKey } from '../../server/workspace-input.mjs';

export const sessionModes = [
  { id: 'focused', name: 'Focus', app: 'focus', detail: 'A single task, quieter alerts, and a focus timer.', action: 'Open Focus' },
  { id: 'overwhelmed', name: 'Reset', app: 'reset', detail: 'A quieter workspace and step-by-step grounding.', action: 'Open Reset Room' },
  { id: 'tired', name: 'Gentle', app: null, detail: 'A compact draft card, larger text, and less motion.', action: 'Open Gentle workspace' },
  { id: 'steady', name: 'Everyday', app: null, detail: 'Your full desktop with today’s work and all your tools.', action: 'Open Everyday workspace' },
];

export function webDestination(input) {
  const value = typeof input === 'string' ? input.trim() : '';
  if (!value || value.length > 600) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return publicHttps(value);
  if (!/\s/.test(value) && value.includes('.')) return publicHttps('https://' + value);
  const url = new URL('https://duckduckgo.com/');
  url.searchParams.set('q', value);
  return url.href;
}

