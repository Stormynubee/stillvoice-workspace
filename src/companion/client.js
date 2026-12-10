import { useCallback, useEffect, useState } from 'react';

export function companionApi() {
  const fn = globalThis.stillvoiceDesktop?.companion;
  return typeof fn === 'function' ? fn : null;
}

export async function companionCall(kind, value) {
  const fn = companionApi();
  if (!fn) return null;
  const result = await fn(kind, value);
  if (result && kind !== 'status' && kind !== 'export' && kind !== 'greet') {
    globalThis.dispatchEvent(new CustomEvent('stillvoice:companion-updated', { detail: result }));
  }
  return result;
}

export function useCompanionStatus() {
  const [status, setStatus] = useState(null);
  const refresh = useCallback(async () => {
    const fn = companionApi();
    if (!fn) { setStatus(null); return null; }
    try {
      const next = await fn('status');
      setStatus(next);
      return next;
    } catch {
      setStatus(null);
      return null;
    }
  }, []);
  useEffect(() => {
    void refresh();
    const on = () => { void refresh(); };
    addEventListener('stillvoice:companion-updated', on);
    return () => removeEventListener('stillvoice:companion-updated', on);
  }, [refresh]);
  return [status, refresh];
}
