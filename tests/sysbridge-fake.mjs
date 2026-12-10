import { createInterface } from 'node:readline';

const seen = new Set();
const lines = createInterface({ input: process.stdin });
lines.on('close', () => process.exit(0));
lines.on('line', line => {
  if (Buffer.byteLength(line) > 512 * 1024) {
    process.stdout.write(JSON.stringify({ v: 2, ok: false, error: 'frame-too-large' }) + '\n');
    return;
  }
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const reply = answer(message);
  if (reply.delay) {
    setTimeout(() => write(reply.body), reply.delay);
    return;
  }
  write(reply);
});

function write(body) {
  process.stdout.write(JSON.stringify(body) + '\n');
}

function answer(message) {
  const keys = Object.keys(message);
  if (message.v === 1 && message.command === 'ping' && keys.length === 3) return { v: 1, id: message.id, ok: true };
  if (message.v === 1 && message.command === 'telemetry-status') {
    return { v: 1, id: message.id, ok: true, data: { connected: false, state: 'device-contract-required' } };
  }
  if (message.v === 1 && message.command === 'list-windows') {
    seen.add('window-1');
    return { v: 1, id: message.id, ok: true, data: [{ id: 'window-1', title: 'Notes', name: 'Notepad', active: true, minimized: false }] };
  }
  if (message.v === 2 && message.command === 'ping') return { v: 2, id: message.id, ok: false, error: 'invalid-request' };
  if (message.v === 2 && message.command === 'window-op') {
    const args = message.args || {};
    if (Object.keys(args).some(key => key !== 'hwnd' && key !== 'op')) return { v: 2, id: message.id, ok: false, error: 'invalid-request' };
    if (!seen.has(args.hwnd)) return { v: 2, id: message.id, ok: false, error: 'stale-hwnd' };
    return { v: 2, id: message.id, ok: true, data: { accepted: true } };
  }
  if (message.v === 2 && message.command === 'sleep') return { delay: 200, body: { v: 2, id: message.id, ok: true } };
  return { v: message.v || 1, id: message.id, ok: false, error: 'invalid-request' };
}
