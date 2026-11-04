import { useEffect, useRef, useState } from 'react';
import './attendance.css';

export function AttendanceKiosk() {
  const kiosk = globalThis.stillvoiceKiosk;
  const video = useRef(null);
  const [session, setSession] = useState(null);
  const [roll, setRoll] = useState('');
  const [message, setMessage] = useState('Enter a roll number, then scan.');
  const [busy, setBusy] = useState(false);
  const stop = useRef(() => {});

  useEffect(() => {
    if (!kiosk) return undefined;
    let active = true;
    const refresh = () => kiosk.status().then(value => { if (active) setSession(value?.ok ? value : null); });
    void refresh();
    const timer = setInterval(refresh, 1000);
    const unsubscribe = kiosk.onClose(() => { stop.current(); if (active) setMessage('Check-in has ended.'); });
    return () => { active = false; clearInterval(timer); unsubscribe(); stop.current(); };
  }, [kiosk]);

  async function scan(event) {
    event.preventDefault();
    if (!kiosk || busy) return;
    setBusy(true);
    let camera;
    let attemptId;
    try {
      const begun = await kiosk.begin(roll.trim());
      if (!begun?.ok) { setMessage(begun?.message || 'Ask a teacher to record attendance.'); return; }
      attemptId = begun.attemptId;
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
      stop.current = () => stream.getTracks().forEach(track => track.stop());
      video.current.srcObject = stream;
      await video.current.play();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const deadline = Date.now() + 8_000;
      while (Date.now() < deadline) {
        canvas.width = 640; canvas.height = 480;
        context.drawImage(video.current, 0, 0, 640, 480);
        const pixels = context.getImageData(0, 0, 640, 480).data;
        const result = await kiosk.frame(attemptId, 640, 480, pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.byteLength));
        setMessage(result?.message || 'Ask a teacher to record attendance.');
        if (!result?.ok || result.code === 'checked-in' || result.code === 'already' || result.code === 'recorded') break;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    } catch {
      setMessage('The camera is not available. Ask a teacher to record attendance.');
    } finally {
      stop.current();
      if (attemptId) await kiosk.cancel(attemptId).catch(() => {});
      setRoll('');
      setBusy(false);
    }
  }

  if (!kiosk) return <main className="attendance-kiosk"><h1>Attendance check-in</h1><p>Open check-in from StillVoice on the classroom PC.</p></main>;
  return <main className="attendance-kiosk">
    <p className="attendance-kicker">StillVoice</p>
    <h1>Check in</h1>
    <p>{session ? `${session.className} · ${session.day}` : 'Waiting for the teacher to start check-in.'}</p>
    <form onSubmit={scan}>
      <label>Roll number<input value={roll} onChange={event => setRoll(event.target.value)} autoComplete="off" maxLength={32} required disabled={!session || busy}/></label>
      <button className="button primary" disabled={!session || busy || !roll.trim()}>{busy ? 'Scanning' : 'Scan'}</button>
    </form>
    <video ref={video} muted playsInline aria-label="Check-in camera"/>
    <p role="status">{message}</p>
    <p>Your photo is checked on this PC and is not saved. If scanning does not work, ask a teacher.</p>
  </main>;
}
