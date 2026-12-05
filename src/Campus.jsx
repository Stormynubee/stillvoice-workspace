import { useEffect, useState } from 'react';
import { Bell, CalendarDays, Download, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { campusOf, recordAttendance, schoolStatus } from './core/campus.mjs';
import { nowDate, timeLabel } from './core/workspace.mjs';
import { csv } from './tools/tool-data.mjs';
import { download, newId } from './tools/tool-shared.js';

const statuses = ['Present', 'Absent', 'Late', 'Excused'];
const field = (name, label, type = 'text', options = {}) => ({ name, label, type, ...options });

function Fields({ fields, action, save, t }) {
  const [error, setError] = useState('');
  return <form className="campus-form" onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    if (fields.some(item => !item.optional && !values[item.name])) {
      setError('Complete the required fields.');
      return;
    }
    const problem = save(values);
    setError(problem || '');
    if (!problem) form.reset();
  }}>
    <div className="campus-fields">
      {fields.map(({ name, label, type, optional, entries, ...props }) => <label key={name}>{t(label)}
        {type === 'select' ? <select name={name} required={!optional} {...props}>
          <option value="">{t('Choose')}</option>
          {entries.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select> : type === 'textarea' ? <textarea name={name} rows={3} maxLength={1200} required={!optional} {...props}/>
          : <input name={name} type={type} maxLength={180} required={!optional} {...props}/>}
      </label>)}
    </div>
    <button className="button primary" data-gesture><Plus size={17}/>{t(action)}</button>
    {error && <p role="alert" className="soft">{t(error)}</p>}
  </form>;
}

function Empty({ items, t }) {
  return items.length ? null : <p className="campus-empty">{t('No records yet.')}</p>;
}

function Export({ rows, name, t }) {
  return <button className="button" data-gesture disabled={rows.length < 2}
    onClick={() => download('\ufeff' + csv(rows), name + '.csv', 'text/csv;charset=utf-8')}>
    <Download size={16}/>{t('Export CSV')}
  </button>;
}

function Row({ title, detail, children, remove, t }) {
  const [confirm, setConfirm] = useState(false);
  return <li className="campus-row">
    <div><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
    <div className="campus-row-actions">{children}
      {remove && (confirm ? <>
        <button className="button" data-gesture onClick={() => { remove(); setConfirm(false); }}>{t('Remove')}</button>
        <button className="button" data-gesture onClick={() => setConfirm(false)}>{t('Cancel')}</button>
      </> : <button className="button icon-button" data-gesture aria-label={t('Remove') + ' ' + title} onClick={() => setConfirm(true)}><Trash2 size={16}/></button>)}
    </div>
  </li>;
}

function Clock({ campus, change, t, formatDate }) {
  const [now, setNow] = useState(Date.now);
  const [started, setStarted] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), started === null ? 1000 : 150);
    return () => clearInterval(tick);
  }, [started]);
  return <>
    <div className="campus-clock">
      <div><time>{formatDate(now, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time>
        <p>{formatDate(now, { dateStyle: 'full' })}</p></div>
      <section aria-label={t('Stopwatch')}><small>{t('Stopwatch')}</small><strong>{timeLabel(elapsed + (started === null ? 0 : Math.max(0, now - started)), true)}</strong>
        <div className="campus-row-actions">
          <button className="button" data-gesture onClick={() => {
            const time = Date.now();
            if (started !== null) setElapsed(elapsed + time - started);
            setStarted(started === null ? time : null);
          }}>{t(started === null ? 'Start' : 'Pause')}</button>
          <button className="button" data-gesture onClick={() => { setElapsed(0); setStarted(null); }}>{t('Reset')}</button>
        </div>
      </section>
    </div>
    <h2>{t('Alarms')}</h2>
    <Fields t={t} fields={[field('label', 'Title'), field('scheduled', 'Date and time', 'datetime-local')]} action="Add alarm" save={values => {
      const at = new Date(values.scheduled).getTime();
      if (!Number.isFinite(at) || at <= Date.now()) return 'Choose a future date and time.';
      change(add('alarms', { label: values.label, at }));
    }}/>
    <ul className="campus-list">{campus.alarms.map(alarm => <Row key={alarm.id} t={t} title={alarm.label} detail={formatDate(alarm.at, { dateStyle: 'medium', timeStyle: 'short' })}
      remove={() => change(remove('alarms', alarm.id))}>{alarm.fired && <span className="campus-tag">{t('Rang')}</span>}</Row>)}</ul>
    <Empty t={t} items={campus.alarms}/>
  </>;
}

const add = (key, values) => data => ({ ...data, [key]: [...data[key], { ...values, id: newId() }] });
const alter = (key, id, patch) => data => ({ ...data, [key]: data[key].map(item => item.id === id ? { ...item, ...patch } : item) });
const remove = (key, id) => data => ({ ...data, [key]: data[key].filter(item => item.id !== id) });
const byDate = (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
const urlFor = value => {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* Invalid links stay in the form. */ }
  return '';
};

export default function Campus({ app, state, update, t, formatDate, openApp }) {
  const campus = campusOf(state);
  const change = reducer => update(previous => ({ ...previous, campus: reducer(campusOf(previous)) }));
  const [day, setDay] = useState(nowDate);
  const [className, setClassName] = useState('');
  const [role, setRole] = useState('student');
  const [checks, setChecks] = useState({});
  const today = nowDate();
  const students = campus.roster.filter(student => !className || student.className === className);
  const studentById = new Map(campus.roster.map(student => [student.id, student.name]));
  const classes = [...new Set(campus.roster.map(student => student.className))].sort();
  const classFilter = classes.length > 0 && <label className="campus-filter">{t('Class')} <select value={className} onChange={event => setClassName(event.target.value)}><option value="">{t('All classes')}</option>
    {classes.map(name => <option key={name}>{name}</option>)}</select></label>;
  const titles = { clock: 'Clock', roster: 'Class Roster', attendance: 'Attendance', assignments: 'Assignments', timetable: 'Timetable', grades: 'Gradebook', notices: 'Noticeboard', resources: 'Resources' };

  return <section className="app-page campus-page" aria-label={t(titles[app])}>
    <div className="view-heading"><h1>{t(titles[app])}</h1></div>
    {app === 'clock' && <Clock campus={campus} change={change} t={t} formatDate={formatDate}/>}
    {app === 'roster' && <>
      <Fields t={t} fields={[field('name', 'Name'), field('className', 'Class'), field('roll', 'Roll number')]} action="Add student" save={values => {
        if (campus.roster.some(student => student.className.toLowerCase() === values.className.toLowerCase() && student.roll.toLowerCase() === values.roll.toLowerCase())) return 'That roll number is already in this class.';
        change(add('roster', values));
      }}/>
      <div className="campus-toolbar">{classFilter}<Export t={t} name="roster" rows={[[t('Name'), t('Class'), t('Roll number')], ...students.map(s => [s.name, s.className, s.roll])]}/></div>
      <ul className="campus-list">{students.map(student => <Row key={student.id} t={t} title={student.name} detail={student.className + ' · ' + student.roll}
        remove={() => change(remove('roster', student.id))}/>)}</ul>
      <Empty items={students} t={t}/>
    </>}
    {app === 'attendance' && <>
      <div className="campus-toolbar">
        <label className="campus-filter">{t('Date')} <input type="date" value={day} onChange={event => setDay(event.target.value || today)}/></label>{classFilter}
        <button className="button" data-gesture disabled={!students.length} onClick={() => change(data => {
          const dayMarks = { ...data.attendance[day] };
          students.forEach(student => { dayMarks[student.id] ??= 'present'; });
          return { ...data, attendance: { ...data.attendance, [day]: dayMarks } };
        })}>{t('Mark all present')}</button>
        <Export t={t} name={'attendance-' + day} rows={[[t('Date'), t('Class'), t('Roll number'), t('Name'), t('Attendance')],
          ...students.map(s => [day, s.className, s.roll, s.name, campus.attendance[day]?.[s.id] ?? 'unmarked'])]}/>
      </div>
      {students.length > 0 && <p className="soft">{statuses.map(label => t(label) + ' ' + students.filter(student => campus.attendance[day]?.[student.id] === label.toLowerCase()).length).join(' · ')}</p>}
      <ul className="campus-list">{students.map(student => <Row key={student.id} t={t} title={student.name} detail={student.className + ' · ' + student.roll}>
        <select aria-label={t('Attendance') + ' · ' + student.name} value={campus.attendance[day]?.[student.id] || ''} onChange={event => {
          const status = event.currentTarget.value;
          change(data => ({ ...data, attendance: recordAttendance(data.attendance, day, student.id, status) }));
        }}><option value="">{t('Unmarked')}</option>{statuses.map(label => <option key={label} value={label.toLowerCase()}>{t(label)}</option>)}</select>
      </Row>)}</ul>
      {!campus.roster.length && <button className="button" data-gesture onClick={() => openApp('roster')}>{t('Add student')}</button>}
    </>}
    {app === 'assignments' && <>
      <div className="segmented campus-mode" aria-label={t('Assignments')} role="group">{['student', 'teacher'].map(mode =>
        <button key={mode} data-gesture aria-pressed={role === mode} onClick={() => setRole(mode)}>{t(mode === 'student' ? 'Student' : 'Teacher')}</button>)}</div>
      {role === 'teacher' && <Fields t={t} fields={[field('title', 'Title'), field('subject', 'Subject'), field('due', 'Due date', 'date'),
        field('instructions', 'Instructions', 'textarea', { optional: true }), field('checklist', 'Checklist', 'textarea', { optional: true, placeholder: t('One item per line') })]}
        action="Add assignment" save={values => { change(add('assignments', { ...values, status: 'pending' })); }}/>}
      <ul className="campus-list">{[...campus.assignments].sort((a, b) => a.due.localeCompare(b.due)).map(item => {
        const checklist = item.checklist.split('\n').map(line => line.trim()).filter(Boolean);
        const checked = item.checked ?? [];
        return <li key={item.id} className="campus-card">
          <div className="campus-card-heading"><div><h2>{item.title}</h2><p>{item.subject} · <CalendarDays size={14}/> {item.due}</p></div>
            <span className={'campus-tag ' + (schoolStatus(item, today) === 'Overdue' ? 'urgent' : '')}>{t(schoolStatus(item, today))}</span></div>
          {item.instructions && <p className="campus-message">{item.instructions}</p>}
          {checklist.length > 0 && <div className="campus-checks" aria-label={t('Checklist')}>{checklist.map((line, index) => <label key={index}>
            <input type="checkbox" data-gesture checked={checked.includes(index)} onChange={event => {
              const next = event.target.checked ? [...checked, index] : checked.filter(point => point !== index);
              change(alter('assignments', item.id, { checked: next }));
            }}/>{line}</label>)}</div>}
          {item.feedback && <p className="campus-message"><strong>{t('Feedback')}</strong> {item.feedback}</p>}
          {item.submission && <details><summary>{t('Submitted draft')} · {item.submission.title}</summary>
            <p className="campus-message campus-submission">{item.submission.body}</p></details>}
          {role === 'student' && item.status === 'pending' && state.drafts.length > 0 && <label className="shell-field">{t('Attach a draft')}
            <select value={checks[item.id] ?? ''} onChange={event => setChecks({ ...checks, [item.id]: event.target.value })}>
              <option value="">{t('No draft attached')}</option>
              {state.drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.title}</option>)}
            </select></label>}
          {role === 'student' && <div className="campus-row-actions"><button className="button" data-gesture onClick={() => openApp('write')}>{t('Write')}</button>
            {item.status === 'pending' && <button className="button primary" data-gesture onClick={() => {
              const draft = state.drafts.find(entry => entry.id === checks[item.id]);
              const submission = draft ? { title: draft.title, body: draft.body } : null;
              change(alter('assignments', item.id, { status: 'submitted', submission }));
            }}>{t('Mark submitted')}</button>}</div>}
          {role === 'teacher' && item.status === 'submitted' && <Fields t={t} fields={[field('feedback', 'Feedback', 'textarea', { optional: true })]}
            action="Mark reviewed" save={({ feedback }) => { change(alter('assignments', item.id, { status: 'reviewed', feedback })); }}/>}
          {role === 'teacher' && item.status === 'reviewed' && <button className="button" data-gesture
            onClick={() => change(alter('assignments', item.id, { status: 'pending', feedback: '', submission: null, checked: [] }))}>{t('Reopen assignment')}</button>}
        </li>;
      })}</ul>
      <Empty items={campus.assignments} t={t}/>
    </>}
    {app === 'timetable' && <>
      <Fields t={t} fields={[field('title', 'Subject'), field('date', 'Date', 'date'), field('time', 'Time', 'time'), field('room', 'Room', 'text', { optional: true })]}
        action="Add class" save={values => { change(add('classes', values)); }}/>
      <div className="campus-toolbar"><h2>{t('Upcoming classes')}</h2>
        <Export t={t} name="timetable" rows={[[t('Subject'), t('Date'), t('Time'), t('Room')], ...campus.classes.map(c => [c.title, c.date, c.time, c.room])]}/></div>
      <ul className="campus-list">{[...campus.classes].sort(byDate).map(item => <Row key={item.id} t={t} title={item.title}
        detail={[item.date, item.time, item.room].filter(Boolean).join(' · ')} remove={() => change(remove('classes', item.id))}/>)}</ul>
      <Empty items={campus.classes} t={t}/>
    </>}
    {app === 'grades' && <>
      {campus.roster.length ? <Fields t={t} fields={[field('student', 'Student', 'select', { entries: campus.roster.map(item => ({ id: item.id, label: item.name + ' · ' + item.className })) }),
        field('subject', 'Subject'), field('score', 'Score', 'number', { min: 0, step: 'any' }), field('outOf', 'Maximum', 'number', { min: 1, step: 'any' }),
        field('feedback', 'Feedback', 'textarea', { optional: true })]} action="Add grade" save={values => {
        if (Number(values.score) > Number(values.outOf)) return 'The score exceeds the maximum.';
        change(add('grades', { ...values, studentName: studentById.get(values.student) }));
      }}/> : <button className="button" data-gesture onClick={() => openApp('roster')}>{t('Add student')}</button>}
      <div className="campus-toolbar"><Export t={t} name="grades" rows={[[t('Student'), t('Subject'), t('Score'), t('Maximum'), t('Feedback')],
        ...campus.grades.map(g => [studentById.get(g.student) ?? g.studentName, g.subject, g.score, g.outOf, g.feedback])]}/></div>
      <ul className="campus-list">{campus.grades.map(item => <Row key={item.id} t={t} title={(studentById.get(item.student) ?? item.studentName) + ' · ' + item.subject}
        detail={item.feedback} remove={() => change(remove('grades', item.id))}><span className="campus-tag">{item.score} / {item.outOf}</span></Row>)}</ul>
      <Empty items={campus.grades} t={t}/>
    </>}
    {app === 'notices' && <>
      <Fields t={t} fields={[field('title', 'Title'), field('message', 'Message', 'textarea')]} action="Post notice" save={values => { change(add('notices', values)); }}/>
      <ul className="campus-list">{[...campus.notices].reverse().map(item => <Row key={item.id} t={t} title={item.title} detail={item.message}
        remove={() => change(remove('notices', item.id))}><Bell size={16} aria-hidden="true"/></Row>)}</ul>
      <Empty items={campus.notices} t={t}/>
    </>}
    {app === 'resources' && <>
      <Fields t={t} fields={[field('title', 'Title'), field('subject', 'Subject'), field('link', 'Link', 'url')]} action="Add resource" save={values => {
        const link = urlFor(values.link);
        if (!link) return 'Enter a web address starting with https:// or http://.';
        change(add('resources', { ...values, link }));
      }}/>
      <div className="campus-toolbar"><button className="button" data-gesture onClick={() => openApp('files')}>{t('Files')}</button>
        <Export t={t} name="resources" rows={[[t('Title'), t('Subject'), t('Link')], ...campus.resources.map(item => [item.title, item.subject, item.link])]}/></div>
      <ul className="campus-list">{campus.resources.map(item => <Row key={item.id} t={t} title={item.title} detail={item.subject + ' · ' + item.link}
        remove={() => change(remove('resources', item.id))}><button className="button" data-gesture
          onClick={() => navigator.clipboard?.writeText(item.link).catch(() => {})}><ExternalLink size={16}/>{t('Copy link')}</button></Row>)}</ul>
      <Empty items={campus.resources} t={t}/>
    </>}
  </section>;
}
