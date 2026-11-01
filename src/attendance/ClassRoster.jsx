import { useEffect, useRef, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { csv } from '../tools/tool-data.mjs';
import { download, newId } from '../tools/tool-shared.js';
import './attendance.css';

function snapshot(video) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = 640;
  canvas.height = 480;
  context.drawImage(video, 0, 0, 640, 480);
  const pixels = context.getImageData(0, 0, 640, 480).data;
  return { width: 640, height: 480, data: pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.byteLength) };
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function ClassRoster({ campus, change, t }) {
  const desktop = globalThis.stillvoiceDesktop;
  const hosted = typeof desktop?.attendance === 'function';
  const [status, setStatus] = useState(null);
  const [className, setClassName] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [message, setMessage] = useState('');
  const [label, setLabel] = useState('');
  const [named, setNamed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [capture, setCapture] = useState(null);
  const [recall, setRecall] = useState(false);
  const video = useRef(null);
  const stopCamera = useRef(() => {});
  const alive = useRef(true);
  const initialAttendance = useRef(campus.attendance);
  const rosterKey = JSON.stringify(campus.roster);

  useEffect(() => {
    if (!hosted) return undefined;
    let active = true;
    const apply = value => { if (active && value) setStatus(current => JSON.stringify(current) === JSON.stringify(value) ? current : value); };
    void desktop.attendance('sync', { roster: campus.roster, attendance: initialAttendance.current }).then(apply);
    const timer = setInterval(() => { void desktop.attendance('status').then(apply); }, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [hosted, desktop, rosterKey]);

  useEffect(() => () => { alive.current = false; stopCamera.current(); }, []);

  const students = campus.roster.filter(student => !className || student.className === className);
  const classes = [...new Set(campus.roster.map(student => student.className))].sort();
  const locked = hosted && !status?.unlocked;

  async function account(kind) {
    setBusy(true);
    try {
      const result = await desktop.attendance(kind, { passphrase });
      if (result) setStatus(result);
      setMessage(result?.message || '');
      if (result?.ok) setPassphrase('');
    } finally { setBusy(false); }
  }

  function release() {
    stopCamera.current();
    stopCamera.current = () => {};
    setCameraOn(false);
    if (video.current) video.current.srcObject = null;
  }

  async function openCamera() {
    release();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
    stopCamera.current = () => stream.getTracks().forEach(track => track.stop());
    video.current.srcObject = stream;
    setCameraOn(true);
    await wait(50);
    await video.current.play();
  }

  async function saveFace(student) {
    if (!hosted || locked || !status?.models) return;
    setBusy(true);
    setCapture(student);
    setRecall(false);
    setNamed(false);
    setLabel('Look straight ahead. Only one person should be in view.');
    let enrollmentId;
    try {
      await openCamera();
      const started = await desktop.attendance('enrollStart', { studentId: student.id });
      if (!started?.ok) { setMessage(started?.message || 'Face enrollment is not available.'); return; }
      enrollmentId = started.enrollmentId;
      let captured = 0;
      let attempts = 0;
      while (captured < 3 && attempts < 40 && alive.current) {
        attempts += 1;
        const frame = await desktop.attendance('enrollFrame', { enrollmentId, ...snapshot(video.current) });
        captured = frame?.captured ?? captured;
        setNamed(false);
        setLabel(frame?.message || `${captured} of 3 clear frames`);
        if (!frame?.ok) break;
        await wait(350);
      }
      if (!alive.current || captured < 3) {
        await desktop.attendance('enrollCancel', { enrollmentId });
        setMessage('Capture a clear, single face before saving enrollment.');
        return;
      }
      const saved = await desktop.attendance('enrollFinish', { enrollmentId });
      enrollmentId = null;
      setStatus(saved);
      setNamed(true);
      setLabel(`${student.name} · ${student.roll}`);
      setMessage(saved?.message || `Face saved for ${student.name}.`);
    } catch {
      if (enrollmentId) await desktop.attendance('enrollCancel', { enrollmentId }).catch(() => {});
      setMessage('The camera is not available. The student is saved, and attendance can still be recorded manually.');
    } finally {
      release();
      setCapture(null);
      setBusy(false);
    }
  }

  async function recallNames() {
    if (recall) { release(); return; }
    if (!className) { setMessage('Choose one class before recalling names.'); return; }
    setBusy(true);
    setRecall(true);
    setCapture(null);
    setNamed(false);
    setLabel('Looking for one face');
    let running = true;
    try {
      await openCamera();
      const stopTracks = stopCamera.current;
      stopCamera.current = () => { running = false; stopTracks(); };
      while (running && alive.current) {
        const result = await desktop.attendance('recall', { className, ...snapshot(video.current) });
        const matched = result?.code === 'named';
        setNamed(matched);
        setLabel(matched ? `${result.name} · ${result.roll}` : (result?.message || 'Not recognized'));
        await wait(280);
      }
    } catch {
      setMessage('The camera is not available.');
    } finally {
      release();
      setRecall(false);
      setBusy(false);
    }
  }

  function addStudent(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    if (!values.name || !values.className || !values.roll) return;
    if (campus.roster.some(student => student.className.toLowerCase() === values.className.toLowerCase() && student.roll.toLowerCase() === values.roll.toLowerCase())) {
      setMessage('That roll number is already in this class.');
      return;
    }
    const student = { ...values, id: newId() };
    change(data => ({ ...data, roster: [...data.roster, student] }));
    form.reset();
    setMessage('');
    if (hosted) setCapture(student);
  }

  return <div className="attendance-register">
    <p>Add a student, then capture one face for that name. Recall shows the name on the person in view. The photograph is not saved.</p>
    {hosted && status && !status.configured && <form className="campus-form" onSubmit={event => { event.preventDefault(); void account('setup'); }}>
      <label>Staff passphrase<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={passphrase} onChange={event => setPassphrase(event.target.value)} required/></label>
      <button className="button primary" disabled={busy}>Save staff passphrase</button>
    </form>}
    {hosted && status?.configured && locked && <form className="campus-form" onSubmit={event => { event.preventDefault(); void account('unlock'); }}>
      <label>Staff passphrase<input type="password" autoComplete="current-password" value={passphrase} onChange={event => setPassphrase(event.target.value)} required/></label>
      <button className="button primary" disabled={busy}>Unlock attendance</button>
    </form>}
    {hosted && status?.models === false && <p>To enable face recall, run <code>node scripts/Setup-AttendanceModels.mjs</code> once on this PC.</p>}
    <form className="campus-form" onSubmit={addStudent}>
      <div className="campus-fields">
        <label>{t('Name')}<input name="name" required maxLength={180}/></label>
        <label>{t('Class')}<input name="className" required maxLength={180}/></label>
        <label>{t('Roll number')}<input name="roll" required maxLength={180}/></label>
      </div>
      <button className="button primary" data-gesture><Plus size={17}/>{t('Add student')}</button>
    </form>
    <div className="campus-toolbar">
      {classes.length > 0 && <label className="campus-filter">{t('Class')} <select aria-label="Filter by class" value={className} onChange={event => setClassName(event.target.value)}>
        <option value="">{t('All classes')}</option>{classes.map(name => <option key={name}>{name}</option>)}
      </select></label>}
      <button className="button" data-gesture disabled={students.length < 1} onClick={() => download(`\ufeff${csv([[t('Name'), t('Class'), t('Roll number')], ...students.map(student => [student.name, student.className, student.roll])])}`, 'roster.csv', 'text/csv;charset=utf-8')}>
        <Download aria-hidden size={16}/>{t('Export CSV')}</button>
      {hosted && status?.unlocked && <button className="button primary" type="button" disabled={!className || (busy && !recall)} onClick={() => void recallNames()}>{recall ? 'Stop recall' : 'Recall names'}</button>}
    </div>
    <div className={'recall-stage' + (cameraOn ? ' is-live' : '')}>
      <video ref={video} className="attendance-preview" muted playsInline aria-label="Roster camera"/>
      {cameraOn && <div className="face-guide" aria-hidden="true"/>}
      {cameraOn && <p className={'recall-tag' + (named ? ' is-named' : '')} role="status">{label || 'Face the camera'}</p>}
    </div>
    {capture && !busy && <button className="button primary" type="button" disabled={!status?.unlocked || !status?.models} onClick={() => void saveFace(capture)}>Capture face for {capture.name}</button>}
    {!cameraOn && label && <p role="status">{label}</p>}
    {message && <p role="status">{message}</p>}
    <ul className="campus-list">{students.map(student => {
      const enrolled = status?.enrolled?.includes(student.id);
      return <li key={student.id} className="campus-row">
        <div><h2>{student.name}</h2><p>{student.className} · {student.roll}{enrolled ? ' · Face enrolled' : ''}</p></div>
        <div className="campus-row-actions">
          {hosted && status?.unlocked && <button className="button" type="button" disabled={busy || !status.models} onClick={() => { setCapture(student); setMessage(''); }}>{enrolled ? 'Replace face' : 'Add face'}</button>}
          {hosted && enrolled && status?.unlocked && <button className="button" type="button" disabled={busy} onClick={() => void desktop.attendance('removeTemplate', { studentId: student.id }).then(next => { setStatus(next); setMessage(`Face removed for ${student.name}.`); })}>Remove face</button>}
          <button className="button" type="button" data-gesture onClick={() => {
            if (hosted) void desktop.attendance('removeTemplate', { studentId: student.id });
            change(data => ({ ...data, roster: data.roster.filter(item => item.id !== student.id) }));
          }}>{t('Remove')} {student.name}</button>
        </div>
      </li>;
    })}</ul>
    {!students.length && <p className="campus-empty">{t('No records yet.')}</p>}
  </div>;
}
