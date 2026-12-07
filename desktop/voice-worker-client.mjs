import { fork } from 'node:child_process';

const interrupted = 'Local voice recognition was interrupted.';

export function createVoiceWorker({ entry, args, spawn = fork }) {
  let worker;
  let pending;

  function disconnect(error, kill = true) {
    const child = worker;
    worker = undefined;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      pending = undefined;
    }
    if (kill) child?.kill();
  }

  function connect() {
    const child = spawn(entry, args, {
      execArgv: [], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
    });
    child.on('error', () => {
      if (worker === child) disconnect(new Error(interrupted));
    });
    child.once('exit', () => {
      if (worker === child) disconnect(new Error(interrupted), false);
    });
    child.on('message', result => {
      if (worker !== child || !pending) return;
      if (!result || result.error) {
        disconnect(new Error(result?.error || interrupted));
        return;
      }
      const { resolve, timer } = pending;
      pending = undefined;
      clearTimeout(timer);
      resolve(result);
    });
    return child;
  }

  return {
    running: () => Boolean(worker),
    async request(message, deadline) {
      if (pending) throw new Error('The local voice engine is already processing a request.');
      const child = worker ??= connect();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => disconnect(new Error('The local voice engine took too long.')), deadline);
        pending = { resolve, reject, timer };
        try {
          child.send(message, error => {
            if (error && worker === child) disconnect(new Error(interrupted));
          });
        } catch {
          disconnect(new Error(interrupted));
        }
      });
    },
    close: () => disconnect(new Error(interrupted)),
  };
}
