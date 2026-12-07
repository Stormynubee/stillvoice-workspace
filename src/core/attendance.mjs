const statuses = new Set(['present', 'absent', 'late', 'excused']);
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

export const attendanceStatuses = Object.freeze([...statuses]);

export function attendanceKey(className, roll) {
  return `${String(className ?? '').trim().toLowerCase()}\n${String(roll ?? '').trim().toLowerCase()}`;
}

function validStudent(student) {
  return student && typeof student.id === 'string' && student.id && student.id.length <= 80
    && typeof student.name === 'string' && typeof student.className === 'string' && typeof student.roll === 'string'
    && student.name.trim() && student.className.trim() && student.roll.trim();
}

export function localAttendanceDay(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function rosterConflicts(roster) {
  const groups = new Map();
  for (const student of roster) {
    const key = attendanceKey(student.className, student.roll);
    groups.set(key, [...(groups.get(key) ?? []), student.id]);
  }
  return [...groups.entries()].filter(([, ids]) => ids.length > 1).map(([key, ids]) => {
    const [className, roll] = key.split('\n');
    return { className, roll, ids };
  });
}

export function migrateCampusAttendance(campus) {
  const roster = Array.isArray(campus?.roster) ? campus.roster.filter(validStudent) : [];
  const ids = new Set(roster.map(student => student.id));
  const marks = {};
  const source = campus?.attendance && typeof campus.attendance === 'object' ? campus.attendance : {};
  for (const [day, row] of Object.entries(source)) {
    if (!dayPattern.test(day) || !row || typeof row !== 'object' || Array.isArray(row)) continue;
    for (const [id, status] of Object.entries(row)) {
      if (!ids.has(id) || !statuses.has(status)) continue;
      marks[day] ??= {};
      marks[day][id] = { status, source: 'staff', at: null };
    }
  }
  return { marks, ambiguous: rosterConflicts(roster) };
}

export function projectAttendance(marks) {
  const projected = {};
  for (const [day, row] of Object.entries(marks ?? {})) {
    if (!dayPattern.test(day) || !row || typeof row !== 'object') continue;
    const next = {};
    for (const [id, record] of Object.entries(row)) {
      if (statuses.has(record?.status)) next[id] = record.status;
    }
    if (Object.keys(next).length) projected[day] = next;
  }
  return projected;
}

export function findRoll(roster, className, roll) {
  const key = attendanceKey(className, roll);
  const matches = roster.filter(student => attendanceKey(student.className, student.roll) === key);
  if (matches.length !== 1) return null;
  return matches[0];
}

function copyMarks(marks) {
  const next = {};
  for (const [day, row] of Object.entries(marks ?? {})) next[day] = { ...row };
  return next;
}

export function applyAttendanceMark(marks, { day, studentId, status = null, source, at }) {
  if (!dayPattern.test(day) || typeof studentId !== 'string' || !studentId || !['staff', 'kiosk'].includes(source)) {
    return { marks, result: 'invalid' };
  }
  if (status !== null && !statuses.has(status)) return { marks, result: 'invalid' };
  if (source === 'kiosk' && status !== 'present') return { marks, result: 'invalid' };
  const next = copyMarks(marks);
  const row = { ...(next[day] ?? {}) };
  const current = row[studentId] ?? null;
  if (source === 'kiosk') {
    if (current?.status === 'present') return { marks, result: 'unchanged', record: current };
    if (current) return { marks, result: 'blocked', record: current };
    row[studentId] = { status: 'present', source: 'kiosk', at };
  } else if (status) {
    row[studentId] = { status, source: 'staff', at };
  } else {
    delete row[studentId];
  }
  if (Object.keys(row).length) next[day] = row;
  else delete next[day];
  return { marks: next, result: status || source === 'kiosk' ? 'saved' : 'cleared', record: row[studentId] ?? null };
}
