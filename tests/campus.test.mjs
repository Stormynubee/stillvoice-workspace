import assert from 'node:assert/strict';
import test from 'node:test';
import { campusNotices, dueAlarms, schoolStatus, recordAttendance } from '../src/core/campus.mjs';
import { localize, shellPreferences } from '../src/core/shell.mjs';

test('attendance changes only the selected student and date', () => {
  let attendance = recordAttendance({}, '2026-12-05', 'a', 'present');
  attendance = recordAttendance(attendance, '2026-12-05', 'b', 'late');
  attendance = recordAttendance(attendance, '2026-12-06', 'a', 'absent');
  assert.equal(attendance['2026-12-05'].a, 'present');
  assert.equal(attendance['2026-12-05'].b, 'late');
  assert.equal(attendance['2026-12-06'].a, 'absent');
});

test('assignment status respects completion and date', () => {
  assert.equal(schoolStatus({ due: '2026-12-04' }, '2026-12-05'), 'Overdue');
  assert.equal(schoolStatus({ due: '2026-12-05', status: 'submitted' }, '2026-12-05'), 'Submitted');
  assert.equal(schoolStatus({ due: '2026-12-05' }, '2026-12-05'), 'Due today');
});

test('alarms trigger once and notices honor dismissed IDs', () => {
  const alarms = [{ id: 'a', label: 'Class starts', at: 200 }, { id: 'b', at: 300, fired: true }, { id: 'c', at: 600 }];
  assert.deepEqual(dueAlarms(alarms, 300).map(a => a.id), ['a']);
  const notices = campusNotices({ alarms: [{ ...alarms[0], fired: true }], notices: [{ id: 'n', title: 'Room change' }], dismissed: ['alarm:a'] }, '2026-12-05');
  assert.deepEqual(notices.map(n => n.id), ['notice:n']);
});

test('shell sanitizes settings and selects real translated labels', () => {
  const value = shellPreferences({ language: 'or', brightness: 190, pins: ['write', 'write', 'invalid'] });
  assert.equal(value.brightness, 100);
  assert.deepEqual(value.pins, ['write']);
  assert.equal(value.language, 'or');
  assert.equal(localize('hi', 'Clock'), 'घड़ी');
  assert.equal(localize('or', 'Clock'), 'ଘଡ଼ି');
  assert.equal(localize('hi', 'Missing phrase'), 'Missing phrase');
});
