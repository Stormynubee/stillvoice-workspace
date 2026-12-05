import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { commandMatchesDocument, pairRequest, pairingError } from './protocol.mjs';

export function usePairing({ snapshot, onCommand }) {
  const latest = useRef({ snapshot, onCommand });
  useLayoutEffect(() => {
    latest.current = { snapshot, onCommand };
  }, [snapshot, onCommand]);
  const [session, setSession] = useState(null);
  const [pending, setPending] = useState(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lastCommand, setLastCommand] = useState(null);
  const processed = useRef(new Map());
  const active = useRef(null);
  const starting = useRef(false);

  const disconnect = useCallback(async () => {
    const token = active.current;
    active.current = null;
    setSession(null);
    setPending(null);
    setConnected(false);
    setError('');
    setLastCommand(null);
    if (!token) return;
    try {
      await pairRequest('host/revoke', {}, token);
    } catch (requestError) {
      if (requestError.message !== 'session_closed' && !active.current) {
        setError('The local controller disconnected. The old invitation will finish expiring on the server.');
      }
    }
  }, []);

  const startInvite = useCallback(async () => {
    if (active.current || starting.current) return;
    starting.current = true;
    setBusy(true);
    setError('');
    setLastCommand(null);
    try {
      const result = await pairRequest('host/start');
      processed.current.clear();
      active.current = result.hostToken;
      setSession(result);
    } catch (requestError) {
      setError(pairingError(requestError.message));
    } finally {
      starting.current = false;
      setBusy(false);
    }
  }, []);

  const approve = useCallback(async () => {
    const token = active.current;
    if (!token || !pending) return;
    setBusy(true);
    setError('');
    try {
      await pairRequest('host/approve', { requestId: pending.id }, token);
      if (active.current !== token) return;
      setConnected(true);
      setPending(null);
    } catch (requestError) {
      if (active.current === token) setError(pairingError(requestError.message));
    } finally {
      setBusy(false);
    }
  }, [pending]);

  useEffect(() => {
    const token = session?.hostToken;
    if (!token) return undefined;
    let stopped = false;
    let timeout;
    function isCurrent() {
      return !stopped && active.current === token;
    }
    async function sync() {
      try {
        const update = await pairRequest('host/sync', { snapshot: latest.current.snapshot }, token);
        if (!isCurrent()) return;
        setPending(update.pending);
        setConnected(update.connected);
        setError('');
        for (const command of update.commands) {
          if (!isCurrent()) return;
          let result = processed.current.get(command.id);
          if (!result) {
            const current = latest.current;
            try {
              result = commandMatchesDocument(command, current.snapshot)
                ? await current.onCommand?.(command, current.snapshot)
                : { ok: false, error: 'stale_document' };
            } catch {
              result = { ok: false, error: 'command_failed' };
            }
            if (!isCurrent()) return;
            result = result?.ok === true
              ? { ok: true, snapshot: result.snapshot }
              : { ok: false, error: result?.error || 'unavailable' };
            processed.current.set(command.id, result);
            if (processed.current.size > 1024) processed.current.delete(processed.current.keys().next().value);
          }
          await pairRequest('host/ack', {
            id: command.id,
            ok: result.ok,
            error: result.error,
            snapshot: result.snapshot ?? latest.current.snapshot,
          }, token);
          if (isCurrent()) setLastCommand({ action: command.action, ok: result.ok });
        }
      } catch (requestError) {
        if (!isCurrent()) return;
        if (requestError.message === 'session_closed') {
          active.current = null;
          setSession(null);
          setPending(null);
          setConnected(false);
        }
        setError(pairingError(requestError.message));
      } finally {
        if (isCurrent()) timeout = setTimeout(sync, 700);
      }
    }
    void sync();
    return () => {
      stopped = true;
      clearTimeout(timeout);
    };
  }, [session]);

  const invite = session && !connected && !pending ? {
    code: session.code,
    inviteToken: session.inviteToken,
    companionBases: session.companionBases,
    expiresAt: session.expiresAt,
  } : null;
  return { invite, pending, connected, busy, error, lastCommand, startInvite, approve, disconnect };
}
