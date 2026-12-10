import { spawn as spawnProcess } from 'node:child_process';
import { resolve } from 'node:path';

export function resolveSysBridge({ packaged, resourcesPath, appPath, devOverride }) {
  if (packaged) return resolve(resourcesPath, 'sysbridge', 'SysBridge.exe');
  return devOverride ? resolve(devOverride) : resolve(appPath, 'resources', 'sysbridge', 'SysBridge.exe');
}

const maxFrame = 512 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
const events = new Set(['open-start', 'open-window-switcher', 'show-lock-screen', 'disconnect-failed',
  'session-connected', 'session-disconnected']);
const knownCommands = new Set(['ping', 'arm', 'recover', 'disconnect', 'list-apps', 'list-windows',
  'launch-app', 'activate-window', 'telemetry-status']);
const isId = id => typeof id === 'string' && /^[a-z0-9:_-]{1,64}$/i.test(id);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasText = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit;
const isWindows = value => Array.isArray(value) && value.length <= 160 && value.every(item =>
  isObject(item) && isId(item.id) && hasText(item.title, 192) &&
  typeof item.active === 'boolean' && typeof item.minimized === 'boolean');
const isApps = value => Array.isArray(value) && value.length <= 256 && value.every(item =>
  isObject(item) && isId(item.id) && hasText(item.name, 260));

export function superviseSysBridge({
  executable, args, spawn = spawnProcess, onFailure = () => {}, onEvent = () => {},
  onDiagnostic = () => {}, timeoutMs = 3500, startupMs = timeoutMs, heartbeatMs = 1000,
}) {
  const child = spawn(executable, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map();
  let available = false;
  let stopped = false;
  let sequence = 0;
  let frame = Buffer.alloc(0);
  let heartbeat;
  let killTimer;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const closed = new Promise(resolve => child.once('close', () => {
    clearTimeout(killTimer);
    resolve();
  }));
  const startup = setTimeout(() => stop(new Error('SysBridge startup timed out.')), startupMs);
  const fail = error => stop(error);

  function stop(error) {
    if (stopped) return;
    stopped = true;
    available = false;
    clearTimeout(startup);
    clearInterval(heartbeat);
    const reason = error ?? new Error('SysBridge closed.');
    rejectReady(reason);
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(reason);
    }
    pending.clear();
    child.stdin.end();
    killTimer = setTimeout(() => child.kill(), 4000);
    killTimer.unref();
    if (error) onFailure(error);
  }

  function request(command, args) {
    if (!available) return Promise.reject(new Error('SysBridge is unavailable.'));
    if (!knownCommands.has(command) || pending.size >= 32) return Promise.reject(new Error('Invalid SysBridge request.'));
    const id = 'main-' + ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        const error = new Error('SysBridge request timed out: ' + command);
        reject(error);
        stop(error);
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer, command });
      child.stdin.write(JSON.stringify({ v: 1, id, command, args }) + '\n', error => { if (error) fail(error); });
    });
  }

  function handle(message) {
    if (!isObject(message) || message.v !== 1) throw new Error('Invalid SysBridge envelope.');
    if (message.event === 'ready' && !available && message.data?.mode === 'overlay') {
      available = true;
      clearTimeout(startup);
      resolveReady();
      if (heartbeatMs) {
        heartbeat = setInterval(() => {
          if (![...pending.values()].some(entry => entry.command === 'ping')) {
            void request('ping').catch(fail);
          }
        }, heartbeatMs);
        heartbeat.unref();
      }
      return;
    }
    if (!available) throw new Error('SysBridge sent data before the handshake.');
    if (events.has(message.event) && message.data == null) onEvent(message);
    else if (message.event === 'windows-changed' && isWindows(message.data)) onEvent(message);
    else {
      const entry = pending.get(message.id);
      if (!entry || typeof message.ok !== 'boolean' || message.event !== undefined)
        throw new Error('Unexpected SysBridge message.');
      if (!message.ok && !isId(message.error)) throw new Error('Invalid SysBridge error.');
      if (message.ok && ((entry.command === 'list-windows' && !isWindows(message.data)) ||
        (entry.command === 'list-apps' && !isApps(message.data)))) throw new Error('Invalid SysBridge data.');
      clearTimeout(entry.timer);
      pending.delete(message.id);
      if (message.ok) entry.resolve(message.data);
      else entry.reject(new Error(message.error));
    }
  }

  child.stdout.on('data', chunk => {
    if (stopped) return;
    try {
      let offset = 0;
      while (offset < chunk.length && !stopped) {
        const newline = chunk.indexOf(10, offset);
        const part = chunk.subarray(offset, newline < 0 ? chunk.length : newline);
        if (frame.length + part.length > maxFrame) throw new Error('SysBridge frame is too large.');
        frame = frame.length ? Buffer.concat([frame, part]) : part;
        if (newline < 0) break;
        handle(JSON.parse(decoder.decode(frame)));
        frame = Buffer.alloc(0);
        offset = newline + 1;
      }
    } catch (error) { fail(error); }
  });
  child.stderr.on('data', chunk => onDiagnostic(chunk.toString().trim().slice(0, 2048)));
  child.stdin.on('error', fail);
  child.stdout.on('error', fail);
  child.once('error', fail);
  child.once('exit', (code, signal) => fail(new Error('SysBridge exited (' + (signal ?? code) + ').')));
  return { ready, closed, request, close: () => stop() };
}
