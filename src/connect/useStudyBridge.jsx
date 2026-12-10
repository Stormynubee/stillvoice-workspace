import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createStudyBridge } from '../core/study-bridge.mjs';

export function useStudyBridge({ state, save, open, available }) {
  const [view, setView] = useState({ preview: null, undoId: null });
  const [notice, setNotice] = useState(null);
  const desktop = globalThis.stillvoiceDesktop;
  const [nativeAvailable, setNativeAvailable] = useState(() => !desktop?.studyAvailable);
  const latest = useRef({ state, save, open });
  useLayoutEffect(() => { latest.current = { state, save, open }; });
  const enabled = available && nativeAvailable;
  const [bridge] = useState(() => createStudyBridge({
    state: () => latest.current.state(),
    save: next => latest.current.save(next),
    open: app => latest.current.open(app),
    onChange: setView,
    propose: text => globalThis.stillvoiceDesktop?.studyInterpret?.(text),
    onLowStim: on => dispatchEvent(new CustomEvent('stillvoice:bridge-low-stim', { detail: on === true })),
  }));
  useLayoutEffect(() => {
    bridge.setAvailable(enabled);
  }, [bridge, enabled]);
  useEffect(() => {
    if (!desktop?.studyAvailable) return;
    let current = true;
    let eventSeen = false;
    const unsubscribe = desktop.onStudyAvailability(value => {
      eventSeen = true;
      if (!value) {
        bridge.setAvailable(false);
        setNotice(null);
      }
      setNativeAvailable(value);
    });
    void desktop.studyAvailable().then(value => {
      if (current && !eventSeen) setNativeAvailable(value);
    }).catch(() => {});
    return () => { current = false; unsubscribe(); };
  }, [bridge, desktop]);
  useEffect(() => {
    const timer = setInterval(bridge.expire, 1000);
    let activeRequest;
    const unbind = desktop?.onStudyRequest?.(async ({ ticket, source, request, context }) => {
      const current = { source };
      activeRequest = current;
      const result = await bridge.dispatch(source, request, context);
      if (activeRequest === current && result.message) setNotice({ source, message: result.message });
      void desktop.studyRespond(ticket, result).catch(() => {});
    });
    const onClear = desktop?.onStudyDisconnect?.(source => {
      if (!source || activeRequest?.source === source) activeRequest = null;
      bridge.clear(source);
      setNotice(current => !source || current?.source === source ? null : current);
    });
    return () => { clearInterval(timer); unbind?.(); onClear?.(); };
  }, [bridge, desktop]);
  return {
    ...view, message: notice?.message ?? '', available: enabled,
    dismissMessage: () => setNotice(null),
    clear: bridge.clear,
    viewFor: bridge.viewFor,
    async send(request, source = 'pc') {
      const remote = source === 'pc' ? bridge.source(request.id) : null;
      const result = await bridge.dispatch(source, request);
      setNotice(result.message ? { source: remote ?? source, message: result.message } : null);
      if (result.ok && /^(telegram|discord):/.test(remote ?? '') && request.type !== 'propose') {
        void desktop?.studyPublish?.(remote, request.id, result).catch(() => {});
      }
      return result;
    },
  };
}
