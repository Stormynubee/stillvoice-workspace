import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createStudyBridge } from '../core/study-bridge.mjs';

export function useStudyBridge({ state, save, open, available }) {
  const [view, setView] = useState({ preview: null, undoId: null });
  const [message, setMessage] = useState('');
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
        setMessage('');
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
    const unbind = desktop?.onStudyRequest?.(async ({ ticket, source, request }) => {
      const result = await bridge.dispatch(source, request);
      if (result.message) setMessage(result.message);
      void desktop.studyRespond(ticket, result).catch(() => {});
    });
    const onClear = desktop?.onStudyDisconnect?.(source => bridge.clear(source));
    return () => { clearInterval(timer); unbind?.(); onClear?.(); };
  }, [bridge, desktop]);
  return {
    ...view, message, available: enabled,
    dismissMessage: () => setMessage(''),
    clear: bridge.clear,
    viewFor: bridge.viewFor,
    async send(request, source = 'pc') {
      const remote = source === 'pc' ? bridge.source(request.id) : null;
      const result = await bridge.dispatch(source, request);
      setMessage(result.message || '');
      if (result.ok && /^(telegram|discord):/.test(remote ?? '') && request.type !== 'propose') {
        void desktop?.studyPublish?.(remote, request.id, result).catch(() => {});
      }
      return result;
    },
  };
}
