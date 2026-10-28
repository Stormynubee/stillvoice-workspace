const attendanceOptions = ['present', 'absent', 'late', 'excused'];
const statusLabels = { submitted: 'Submitted', reviewed: 'Reviewed' };
const dates = /^\d{4}-\d{2}-\d{2}$/;

export function campusOf(state) {
  const data = state?.campus ?? {};
  const list = key => Array.isArray(data[key]) ? data[key] : [];
  return {
    roster: list('roster'), assignments: list('assignments'), classes: list('classes'),
    grades: list('grades'), notices: list('notices'), resources: list('resources'),
    alarms: list('alarms'), dismissed: list('dismissed'),
    attendance: data.attendance && typeof data.attendance === 'object' ? data.attendance : {},
  };
}

export function recordAttendance(attendance, day, student, value) {
  if (!dates.test(day) || typeof student !== 'string' || !student || (value && !attendanceOptions.includes(value))) return attendance;
  const records = { ...attendance[day] };
  if (value) records[student] = value;
  else delete records[student];
  return { ...attendance, [day]: records };
}

export function schoolStatus(item, today) {
  if (Object.hasOwn(statusLabels, item.status)) return statusLabels[item.status];
  if (item.due && item.due < today) return 'Overdue';
  if (item.due === today) return 'Due today';
  return 'Pending';
}

export function dueAlarms(alarms, now) {
  return alarms.filter(alarm => !alarm.fired && Number.isFinite(alarm.at) && alarm.at <= now);
}

export function campusNotices(data, today) {
  const campus = campusOf({ campus: data });
  const assignments = campus.assignments.filter(item => ['Due today', 'Overdue'].includes(schoolStatus(item, today)));
  const items = [
    ...campus.alarms.filter(alarm => alarm.fired).map(alarm => ({ id: 'alarm:' + alarm.id, title: alarm.label, app: 'clock', detail: 'Alarms', urgent: true })),
    ...assignments.map(item => ({ id: ['assignment', item.id, item.due].join(':'), title: item.title, detail: schoolStatus(item, today), app: 'assignments' })),
    ...campus.classes.filter(item => item.date === today).map(item => ({ id: ['class', item.id, item.date].join(':'), title: item.title, detail: [item.time, item.room].filter(Boolean).join(' · '), app: 'timetable' })),
    ...campus.notices.map(item => ({ id: 'notice:' + item.id, title: item.title, detail: item.message, app: 'notices' })),
  ];
  return items.filter(item => !campus.dismissed.includes(item.id));
}
