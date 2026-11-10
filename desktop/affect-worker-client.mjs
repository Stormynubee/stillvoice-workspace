import { fork } from 'node:child_process';

const interrupted = 'The local affect engine was interrupted.';
const slow = 'The local affect engine took too long.';

export function createAffectWorker({ entry, args, spawn = fork }) {
  let worker;
  let inflight = null;
  const waiting = new Map();

  function failAll(error) {
    if (inflight) {
      clearTimeout(inflight.timer);
      inflight.reject(error);
      inflight = null;
    }
    for (const pending of waiting.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    waiting.clear();
  }

  function disconnect(error, kill = true) {
    const child = worker;
    worker = undefined;
    failAll(error);
    if (kill) child?.kill();
  }

  function pump() {
    if (inflight || !worker) return;
    const nextType = ['voice-chunk', 'prepare', 'reset', 'unload', 'status', 'fer-frame', 'rppg-step'].find(type => waiting.has(type));
    if (!nextType) return;
    const pending = waiting.get(nextType);
    waiting.delete(nextType);
    inflight = pending;
    try {
      worker.send(pending.message, error => {
        if (error && inflight === pending) disconnect(new Error(interrupted));
      });
    } catch {
      disconnect(new Error(interrupted));
    }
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
      if (worker !== child || !inflight) return;
      const pending = inflight;
      inflight = null;
      clearTimeout(pending.timer);
      if (!result || result.error) pending.reject(new Error(result?.error || interrupted));
      else pending.resolve(result);
      pump();
    });
    return child;
  }

  return {
    running: () => Boolean(worker),
    submit(message, deadline = 4000) {
      if (!message || typeof message.type !== 'string') return Promise.reject(new Error('Invalid affect request.'));
      worker ??= connect();
      const replace = message.type === 'rppg-step' || message.type === 'fer-frame' || message.type === 'reset';
      const previous = waiting.get(message.type);
      if (previous && !replace) return Promise.reject(new Error('The local affect engine is already processing a request.'));
      return new Promise((resolve, reject) => {
        if (previous && replace) {
          clearTimeout(previous.timer);
          previous.resolve({ dropped: true });
        }
        const pending = { message, resolve, reject, timer: null };
        pending.timer = setTimeout(() => {
          if (inflight === pending) disconnect(new Error(slow));
          else if (waiting.get(message.type) === pending) {
            waiting.delete(message.type);
            reject(new Error(slow));
          }
        }, deadline);
        waiting.set(message.type, pending);
        pump();
      });
    },
    close: () => disconnect(new Error(interrupted)),
  };
}
