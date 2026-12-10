export const PROTOCOL = 2;
export const LEGACY_PROTOCOL = 1;

export const SETTINGS_URIS = Object.freeze({
  wifi: 'ms-settings:network-wifi',
  bluetooth: 'ms-settings:bluetooth',
  display: 'ms-settings:display',
  sound: 'ms-settings:sound',
  accessibility: 'ms-settings:easeofaccess',
  mouse: 'ms-settings:mousetouchpad',
  keyboard: 'ms-settings:keyboard',
  notifications: 'ms-settings:notifications',
  'night-light': 'ms-settings:nightlight',
  battery: 'ms-settings:batterysaver',
});

export const FOLDERS = Object.freeze(['documents', 'desktop', 'downloads', 'pictures']);
const WINDOW_OPS = new Set(['minimize', 'maximize', 'restore', 'close']);
const SNAPS = new Set(['left', 'right', 'top']);
const VOLUME_OPS = new Set(['up', 'down', 'set', 'mute', 'status']);
const MEDIA_OPS = new Set(['play', 'pause', 'next', 'previous']);
const POWER_OPS = new Set(['lock', 'sleep', 'sign-out', 'restart', 'shutdown']);
const BANNED = new Set([
  'delete-file', 'move-file', 'rename-file', 'shell', 'powershell', 'cmd', 'terminal',
  'install', 'uninstall', 'registry', 'service', 'elevate', 'clipboard', 'read-window',
  'uia-scrape', 'keylog', 'record-screen', 'firewall', 'account', 'password', 'attendance',
  'showcase-policy',
]);

const label = (en, hi, or) => Object.freeze({ en, hi, or });

function strict(params, allowed, check) {
  if (params == null || typeof params !== 'object' || Array.isArray(params)) return null;
  const keys = Object.keys(params);
  if (keys.some(key => !allowed.includes(key))) return null;
  return check(params) ? { ...params } : null;
}

function sentence(text) {
  return text;
}

const actions = [
  action('battery-status', 0, [], () => ({}), () => sentence('Show the battery status.'), false),
  action('clock', 0, [], () => ({}), () => sentence('Show the date and time.'), false),
  action('volume-level', 0, [], () => ({}), () => sentence('Show the volume.'), false),
  action('list-windows', 0, ['titles'], params => strict(params, ['titles'], value => value.titles === undefined || typeof value.titles === 'boolean'),
    params => sentence(params.titles ? 'Show open windows, including titles.' : 'Show open windows by app name.'), false),
  action('list-apps', 0, [], () => ({}), () => sentence('Show installed apps StillVoice can launch.'), false),
  action('launch-app', 1, ['id'], params => strict(params, ['id'], value => /^[a-z0-9:_-]{1,64}$/i.test(value.id || '')),
    params => sentence('Open ' + params.id + '.'), false),
  action('switch-window', 1, ['hwnd'], params => strict(params, ['hwnd'], value => /^window-[1-9][0-9]{0,5}$/.test(value.hwnd || '')),
    params => sentence('Switch to that window.'), { kind: 'placement' }),
  action('window-op', 1, ['hwnd', 'op'], params => strict(params, ['hwnd', 'op'], value =>
    /^window-[1-9][0-9]{0,5}$/.test(value.hwnd || '') && WINDOW_OPS.has(value.op) && value.op !== 'close'),
    params => sentence(params.op + ' that window.'), { kind: 'placement' }),
  action('close-window', 2, ['hwnd'], params => strict(params, ['hwnd'], value => /^window-[1-9][0-9]{0,5}$/.test(value.hwnd || '')),
    () => sentence('Ask that window to close. You will see its own save prompt if it has one.'), false),
  action('snap', 1, ['hwnd', 'side'], params => strict(params, ['hwnd', 'side'], value =>
    /^window-[1-9][0-9]{0,5}$/.test(value.hwnd || '') && SNAPS.has(value.side)),
    params => sentence('Snap that window to the ' + params.side + '.'), { kind: 'placement' }),
  action('next-monitor', 1, ['hwnd'], params => strict(params, ['hwnd'], value => /^window-[1-9][0-9]{0,5}$/.test(value.hwnd || '')),
    () => sentence('Move that window to the next monitor.'), { kind: 'placement' }),
  action('volume', 1, ['op', 'value'], params => strict(params, ['op', 'value'], value => VOLUME_OPS.has(value.op) && value.op !== 'status'
    && (value.op !== 'set' || Number.isInteger(value.value) && value.value >= 0 && value.value <= 100)
    && (value.op === 'set' || value.value === undefined)),
    params => sentence(params.op === 'set' ? 'Set the volume to ' + params.value + '.' : 'Turn the volume ' + params.op + '.'), { kind: 'volume' }),
  action('media', 1, ['op'], params => strict(params, ['op'], value => MEDIA_OPS.has(value.op)),
    params => sentence(params.op === 'pause' ? 'Pause the music.' : 'Send ' + params.op + ' to the media keys.'), false),
  action('open-folder', 1, ['name'], params => strict(params, ['name'], value => FOLDERS.includes(value.name)),
    params => sentence('Open your ' + params.name + ' folder.'), false),
  action('open-settings', 1, ['name'], params => strict(params, ['name'], value => Object.hasOwn(SETTINGS_URIS, value.name)),
    params => sentence('Open ' + params.name + ' settings.'), false),
  action('brightness', 1, ['op'], params => strict(params, ['op'], value => value.op === 'up' || value.op === 'down'),
    params => sentence('Turn the brightness ' + params.op + '. This only works on some laptops.'), { kind: 'brightness' }),
  action('type-text', 2, ['text'], params => strict(params, ['text'], value => typeof value.text === 'string' && value.text.length > 0 && value.text.length <= 2000 && !/[\u0000-\u001f]/.test(value.text)),
    params => sentence('Type this into the focused app: ' + params.text), false),
  action('screenshot', 2, [], () => ({}), () => sentence('Take a screenshot and show it before saving it in Pictures\\StillVoice.'), false),
  action('open-url', 2, ['url'], params => strict(params, ['url'], value => urlOk(value.url)),
    params => sentence('Open https://' + domainOf(params.url) + ' in the browser.'), false),
  action('power', 3, ['op'], params => strict(params, ['op'], value => POWER_OPS.has(value.op)),
    params => sentence(params.op === 'lock' ? 'Lock the PC.' : params.op + ' the PC.'), false),
];

function action(id, tier, keys, parse, preview, undo) {
  return Object.freeze({ id, tier, keys: Object.freeze(keys), parse, preview, undo, label: label(id, id, id) });
}

const byId = new Map(actions.map(item => [item.id, item]));

export function listActions() {
  return actions.map(item => ({ id: item.id, tier: item.tier, label: item.label.en }));
}

export function validateAction(id, params = {}) {
  if (BANNED.has(id) || !byId.has(id)) return null;
  const item = byId.get(id);
  const parsed = item.parse(params);
  if (!parsed) return null;
  return { id: item.id, tier: item.tier, params: parsed, preview: item.preview(parsed), undo: item.undo || null };
}

export function confirmationFor(checked, { instant = false, source = 'button' } = {}) {
  if (!checked) return { run: false, reason: 'rejected' };
  if (checked.tier === 0) return { run: true, confirm: false };
  if (checked.tier >= 2) return { run: false, confirm: true, countdown: checked.tier === 3 };
  if (source === 'ai') return { run: false, confirm: true, countdown: false };
  if (instant && source !== 'ai') return { run: true, confirm: false };
  return { run: false, confirm: true, countdown: false };
}

export function validateProposal(value) {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('action') || !keys.includes('params')) return null;
  if (typeof value.action !== 'string' || /[{}\n]/.test(value.action)) return null;
  return validateAction(value.action, value.params);
}

export function urlOk(value) {
  if (typeof value !== 'string' || value.length > 300) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname;
  if (!host || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return false;
  return true;
}

export function domainOf(value) {
  return new URL(value).hostname;
}

export function auditRecord({ ts, actionId, tier, source, result, params }) {
  const row = { ts, actionId, tier, source, result };
  if (actionId === 'open-url' && params?.url && urlOk(params.url)) row.domain = domainOf(params.url);
  if (actionId === 'type-text' && typeof params?.text === 'string') row.chars = params.text.length;
  return row;
}

export function routeAction(checked, { bridge = false } = {}) {
  if (!checked) return { via: 'rejected' };
  const electron = new Set(['open-settings', 'open-folder', 'open-url', 'clock']);
  if (!bridge && electron.has(checked.id)) return { via: 'electron' };
  if (!bridge) return { via: 'missing', error: 'PC control needs SysBridge (npm run make)' };
  const legacy = new Set(['list-apps', 'list-windows', 'launch-app', 'battery-status']);
  return { via: 'sysbridge', version: legacy.has(checked.id) ? LEGACY_PROTOCOL : PROTOCOL };
}

export function createPcGate(clock = () => Date.now()) {
  const stamps = [];
  let powerAt = 0;
  let handsOff = false;
  let countdown = null;
  return {
    handsOff: () => {
      handsOff = true;
      countdown = null;
      return { cancelled: true };
    },
    handsOn: () => { handsOff = false; },
    isOff: () => handsOff,
    request(checked, at = clock()) {
      if (handsOff) return { ok: false, reason: 'hands-off' };
      const recent = stamps.filter(stamp => at - stamp < 60_000);
      stamps.length = 0;
      stamps.push(...recent);
      if (stamps.length >= 10) return { ok: false, reason: 'rate' };
      if (checked.tier === 3 && powerAt && at - powerAt < 5 * 60_000) return { ok: false, reason: 'power-rate' };
      stamps.push(at);
      if (checked.tier === 3) {
        powerAt = at;
        countdown = { id: checked.id, endsAt: at + 10_000 };
      }
      return { ok: true, countdown };
    },
    countdown: () => countdown,
  };
}

export function noteForeground(samples, { enabled = false, focusLocked = false, lowStim = false, kiosk = false, overlay = false, screenLocked = false } = {}) {
  if (!enabled || focusLocked || lowStim || kiosk || overlay || screenLocked) return [];
  return samples.filter(item => item && typeof item.name === 'string' && /^[a-z0-9._-]{1,64}$/i.test(item.name) && Number.isFinite(item.t))
    .map(item => ({ type: 'switch', t: item.t, app: item.name.toLowerCase() }));
}

export function pcSenderAllowed({ trusted = false, kiosk = false } = {}) {
  return trusted === true && kiosk !== true;
}

export function publicWindows(rows, { titles = false } = {}) {
  if (!Array.isArray(rows)) return [];
  return rows.map(row => ({
    id: row.id,
    name: typeof row.name === 'string' ? row.name : 'App',
    ...(titles && typeof row.title === 'string' ? { title: row.title.slice(0, 80) } : {}),
  }));
}
