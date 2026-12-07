function sameTarget(a, b) {
  return b !== null && Object.entries(a).every(([key, value]) => b[key] === value);
}

// An asynchronous input owns one action for the life of its captured target.
export function createInputRouter({ getTarget, dispatch, now = () => performance.now(), maxAgeMs = 22_000 }) {
  let nextSession = 0;
  let pending = null;
  return {
    begin(source) {
      const target = getTarget();
      pending = target && { id: ++nextSession, source, target: { ...target }, capturedAt: now() };
      return pending?.id ?? null;
    },
    cancel(sessionId) {
      if (pending?.id === sessionId || sessionId === undefined) pending = null;
    },
    commit(intent) {
      if (!pending || intent.sessionId !== pending.id || intent.source !== pending.source ||
          intent.final !== true || !Number.isSafeInteger(intent.sequence) || intent.sequence < 1) {
        return { ok: false, error: 'invalid_input' };
      }
      const { target, capturedAt } = pending;
      pending = null;
      if (now() - capturedAt > maxAgeMs || !sameTarget(target, getTarget())) {
        return { ok: false, error: 'stale_input' };
      }
      return { ok: true, result: dispatch({ ...intent, target }) };
    },
  };
}
