import { loadAttendanceModels } from './attendance-vision.mjs';

const pending = [];
let models = null;
process.on('message', message => pending.push(message));

models = await loadAttendanceModels(process.argv[2]).catch(() => null);
process.send?.({ type: 'ready', ok: Boolean(models) });

async function handle(message) {
  if (!message || message.type !== 'inspect' || !models) {
    process.send?.({ id: message?.id, ok: false });
    return;
  }
  try {
    const result = await models.inspect(message.rgba, message.width, message.height);
    process.send({ id: message.id, ok: true, faces: result.faces, embedding: result.embedding ? Array.from(result.embedding) : null });
  } catch {
    process.send({ id: message.id, ok: false });
  }
}

process.removeAllListeners('message');
process.on('message', handle);
for (const message of pending) await handle(message);
