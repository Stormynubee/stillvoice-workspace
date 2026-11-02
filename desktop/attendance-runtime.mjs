import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function createAttendanceRuntime(modelDir) {
  const entry = fileURLToPath(new URL('./attendance-worker.mjs', import.meta.url));
  let child = null;
  let sequence = 0;
  const pending = new Map();

  function start() {
    child = fork(entry, [modelDir], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      execPath: process.execPath,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    child.on('message', message => {
      if (!message?.id) return;
      const job = pending.get(message.id);
      if (!job) return;
      pending.delete(message.id);
      clearTimeout(job.timer);
      job.resolve(message);
    });
    child.on('exit', () => {
      child = null;
      for (const job of pending.values()) job.resolve({ ok: false });
      pending.clear();
    });
  }

  return {
    inspect(rgba, width, height) {
      if (!child) start();
      const id = ++sequence;
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolve({ faces: 0, embedding: null });
        }, 12_000);
        pending.set(id, {
          timer, resolve: message => resolve(message.ok ? { faces: message.faces, embedding: message.embedding } : { faces: 0, embedding: null }),
        });
        child.send({ type: 'inspect', id, width, height, rgba: Buffer.from(rgba) });
      });
    },
    close() { child?.kill(); child = null; },
  };
}
