import { spawn as spawnProcess } from 'node:child_process';

const maxFrame = 512 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

export function connectCompanionBridge({ executable, args = ['--probe'], spawn = spawnProcess, timeoutMs = 3500 }) {
  const child = spawn(executable, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map();
  let sequence = 0;
  let frame = Buffer.alloc(0);
  let stopped = false;

  function stop(error) {
    if (stopped) return;
    stopped = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
    child.stdin.end();
    child.kill();
  }

  function request(command, commandArgs, version = 1, timeout = timeoutMs) {
    if (stopped) return Promise.reject(new Error('SysBridge is unavailable.'));
    const id = 'pc-' + ++sequence;
    const body = JSON.stringify({ v: version, id, command, ...(commandArgs ? { args: commandArgs } : {}) }) + '\n';
    if (Buffer.byteLength(body) > maxFrame) return Promise.reject(new Error('SysBridge frame is too large.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('SysBridge request timed out: ' + command));
      }, timeout);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(body, error => { if (error) stop(error); });
    });
  }

  child.stdout.on('data', chunk => {
    try {
      let offset = 0;
      while (offset < chunk.length) {
        const newline = chunk.indexOf(10, offset);
        const part = chunk.subarray(offset, newline < 0 ? chunk.length : newline);
        if (frame.length + part.length > maxFrame) throw new Error('SysBridge frame is too large.');
        frame = frame.length ? Buffer.concat([frame, part]) : part;
        if (newline < 0) break;
        const message = JSON.parse(decoder.decode(frame));
        frame = Buffer.alloc(0);
        offset = newline + 1;
        const entry = pending.get(message.id);
        if (!entry) continue;
        clearTimeout(entry.timer);
        pending.delete(message.id);
        if (message.ok) entry.resolve(message);
        else entry.reject(new Error(message.error || 'error'));
      }
    } catch (error) { stop(error); }
  });
  child.once('error', stop);
  child.unref?.();
  return { request, close: () => stop(new Error('closed')) };
}
