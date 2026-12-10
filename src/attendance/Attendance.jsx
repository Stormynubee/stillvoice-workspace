import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { localAttendanceDay } from '../core/attendance.mjs';
import { recordAttendance } from '../core/campus.mjs';
import { csv } from '../tools/tool-data.mjs';
import { download } from '../tools/tool-shared.js';
import { FaceGreeting } from './FaceGreeting.jsx';
import './attendance.css';

const labels = [['present', 'Present'], ['absent', 'Absent'], ['late', 'Late'], ['excused', 'Excused']];

async function cameraFrames(video, send) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
  video.srcObject = stream;
  await video.play();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const stop = () => stream.getTracks().forEach(track => track.stop());
  async function snap() {
    canvas.width = 640;
    canvas.height = 480;
    context.drawImage(video, 0, 0, 640, 480);
    const pixels = context.getImageData(0, 0, 640, 480).data;
    return send(pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.byteLength));
  }
  return { snap, stop };
}

export function Attendance({ campus, change, t, openApp }) {
  const desktop = globalThis.stillvoiceDesktop;
  const hosted = typeof desktop?.attendance === 'function';
  const [status, setStatus] = useState(null);
  const [day, setDay] = useState(localAttendanceDay());
  const [className, setClassName] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useRef(null);

  async function refresh(next) {
    const value = next ?? await desktop.attendance('status');
    if (!value) return null;
    setStatus(value);
    if (value.marks) change(data => JSON.stringify(data.attendance) === JSON.stringify(value.marks) ? data : { ...data, attendance: value.marks });
    return value;
  }
  const initialAttendance = useRef(campus.attendance);
  const rosterKey = JSON.stringify(campus.roster);
  useEffect(() => {
    if (!hosted) return undefined;
    let active = true;
    void desktop.attendance('sync', { roster: campus.roster, attendance: initialAttendance.current }).then(value => {
      if (active && value?.ok) setStatus(value);
    });
    const timer = setInterval(() => {
      void desktop.attendance('status').then(value => {
        if (!active || !value) return;
        setStatus(current => JSON.stringify(current) === JSON.stringify(value) ? current : value);
      });
    }, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [hosted, desktop, rosterKey]);
  const changeRef = useRef(change);
  changeRef.current = change;
  useEffect(() => {
    if (!status?.marks) return;
    changeRef.current(data => JSON.stringify(data.attendance) === JSON.stringify(status.marks) ? data : { ...data, attendance: status.marks });
  }, [status]);

  const students = campus.roster.filter(student => !className || student.className === className);
  const classes = [...new Set(campus.roster.map(student => student.className))].sort();
  const marks = hosted ? status?.marks ?? {} : campus.attendance;
  const rows = [['Date', 'Class', 'Roll number', 'Name', 'Attendance'],
    ...students.map(student => [day, student.className, student.roll, student.name, marks[day]?.[student.id] ?? 'unmarked'])];

  async function run(kind, input) {
    setBusy(true);
    setMessage('');
    try {
      const result = await desktop.attendance(kind, input);
      if (result) await refresh(result.marks ? result : null);
      setMessage(result?.message || '');
      return result;
    } finally { setBusy(false); }
  }

  async function enroll(student) {
    const result = await run('enrollStart', { studentId: student.id });
    if (!result?.enrollmentId || !preview.current) return;
    let camera;
    try {
      camera = await cameraFrames(preview.current, async data => desktop.attendance('enrollFrame', {
        enrollmentId: result.enrollmentId, width: 640, height: 480, data,
      }));
      preview.current.hidden = false;
      let captured = 0;
      while (captured < 3) {
        const frame = await camera.snap();
        captured = frame?.captured ?? captured;
        if (!frame?.ok) break;
        await new Promise(resolve => setTimeout(resolve, 350));
      }
      await run('enrollFinish', { enrollmentId: result.enrollmentId });
    } catch {
      await desktop.attendance('enrollCancel', { enrollmentId: result.enrollmentId });
      setMessage('The camera is not available. Attendance can still be recorded manually.');
    } finally { camera?.stop(); if (preview.current) preview.current.hidden = true; }
  }

  const locked = hosted && !status?.unlocked;
  return <div className="attendance-register">
    <p>Record attendance manually, or let students check in on this PC. Face enrollment is optional and only stores an encrypted template, never a photo.</p>
    {hosted && !status?.configured && <form className="campus-form" onSubmit={event => { event.preventDefault(); void run('setup', { passphrase }).then(() => setPassphrase('')); }}>
      <label>Staff passphrase<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={passphrase} onChange={event => setPassphrase(event.target.value)} required/></label>
      <button className="button primary" disabled={busy}>Save staff passphrase</button>
    </form>}
    {hosted && status?.configured && locked && <form className="campus-form" onSubmit={event => { event.preventDefault(); void run('unlock', { passphrase }).then(result => { if (result?.ok) setPassphrase(''); }); }}>
      <label>Staff passphrase<input type="password" autoComplete="current-password" value={passphrase} onChange={event => setPassphrase(event.target.value)} required/></label>
      <button className="button primary" disabled={busy}>Unlock attendance</button>
    </form>}
    {hosted && status?.secure === false && <p role="status">Secure storage is unavailable, so face enrollment stays off. Manual attendance still works.</p>}
    {hosted && status?.models === false && <p>To enable face check-in, run <code>node scripts/Setup-AttendanceModels.mjs</code> once on this PC.</p>}
    {status?.ambiguous?.length > 0 && <p role="alert">Some class roll numbers are duplicated. Face check-in stays off for those rolls until the roster has one student per roll.</p>}
    <div className="campus-toolbar">
      <label className="campus-filter">{t('Date')} <input type="date" value={day} onChange={event => setDay(event.target.value || localAttendanceDay())}/></label>
      <label className="campus-filter">{t('Class')} <select value={className} onChange={event => setClassName(event.target.value)}><option value="">{t('All classes')}</option>
        {classes.map(name => <option key={name}>{name}</option>)}</select></label>
      <button className="button" disabled={!students.length || locked || busy} onClick={() => {
        if (!hosted) {
          change(data => {
            const row = { ...data.attendance[day] };
            students.forEach(student => { row[student.id] ??= 'present'; });
            return { ...data, attendance: { ...data.attendance, [day]: row } };
          });
          return;
        }
        void run('markAll', { day, studentIds: students.map(student => student.id) });
      }}>{t('Mark all present')}</button>
      <button className="button" disabled={rows.length < 2} onClick={() => download(`\ufeff${csv([rows[0].map(cell => t(cell)), ...rows.slice(1)])}`, `attendance-${day}.csv`, 'text/csv;charset=utf-8')}>
        <Download aria-hidden size={16}/>{t('Export CSV')}</button>
      {hosted && status?.unlocked && className && <button className="button primary" disabled={busy || day !== status.today} onClick={() => void run('kioskStart', { className, day })}>Start check-in</button>}
      {status?.kiosk && <button className="button" disabled={busy} onClick={() => void run('kioskStop')}>End check-in</button>}
      {hosted && status?.unlocked && <button className="button" disabled={busy} onClick={() => void run('lock')}>Lock attendance</button>}
    </div>
    {hosted && status?.models !== false && <FaceGreeting />}
    <video ref={preview} className="attendance-preview" hidden muted playsInline aria-label="Enrollment camera"/>
    {students.length > 0 && <p className="soft">{labels.map(([, label]) => `${t(label)} ${students.filter(student => marks[day]?.[student.id] === label.toLowerCase()).length}`).join(' · ')}</p>}
    <ul className="campus-list">{students.map(student => {
      const enrolled = status?.enrolled?.includes(student.id);
      return <li key={student.id} className="campus-row">
        <div><h2>{student.name}</h2><p>{student.className} · {student.roll}{enrolled ? ` · ${t('Face enrolled')}` : ''}</p></div>
        <div className="campus-row-actions">
          <select aria-label={`${t('Attendance')} · ${student.name}`} disabled={locked} value={marks[day]?.[student.id] || ''} onChange={event => {
            const value = event.target.value;
            if (!hosted) change(data => ({ ...data, attendance: recordAttendance(data.attendance, day, student.id, value) }));
            else void run('mark', { day, studentId: student.id, status: value });
          }}><option value="">{t('Unmarked')}</option>{labels.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select>
          {hosted && status?.unlocked && (enrolled
            ? <button className="button" disabled={busy} onClick={() => void run('removeTemplate', { studentId: student.id })}>Remove face enrollment</button>
            : <button className="button" disabled={busy || !status.models} onClick={() => void enroll(student)}>Enroll</button>)}
        </div>
      </li>;
    })}</ul>
    {!campus.roster.length && <button className="button" onClick={() => openApp('roster')}>{t('Add student')}</button>}
    {message && <p role="status">{message}</p>}
  </div>;
}
