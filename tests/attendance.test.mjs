import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAttendanceMark, findRoll, migrateCampusAttendance, projectAttendance } from '../src/core/attendance.mjs';
import { cosine, decodeDetections, fitSimilarity, nonMaximumSuppression, FACE_TEMPLATE, MATCH_COSINE, RECALL_MARGIN, recallStudent } from '../desktop/attendance-geometry.mjs';

test('migration keeps historical marks and exposes duplicate rolls', () => {
  const migrated = migrateCampusAttendance({
    roster: [
      { id: 'a', name: 'Asha', className: '10A', roll: '12' },
      { id: 'b', name: 'Neel', className: '10a', roll: '12' },
    ],
    attendance: { '2026-12-05': { a: 'late', b: 'nope', missing: 'present' }, bad: { a: 'present' } },
  });
  assert.equal(migrated.marks['2026-12-05'].a.status, 'late');
  assert.equal(migrated.marks['2026-12-05'].b, undefined);
  assert.equal(migrated.ambiguous.length, 1);
  assert.equal(findRoll(migrated.ambiguous[0] ? [
    { id: 'a', className: '10A', roll: '12' }, { id: 'c', className: '10B', roll: '4' },
  ] : [], '10B', '4').id, 'c');
  assert.equal(projectAttendance(migrated.marks)['2026-12-05'].a, 'late');
});

test('a kiosk can mark present once and cannot replace a teacher mark', () => {
  let marks = {};
  const saved = applyAttendanceMark(marks, { day: '2026-12-07', studentId: 'a', status: 'present', source: 'kiosk', at: 10 });
  assert.equal(saved.result, 'saved');
  const repeat = applyAttendanceMark(saved.marks, { day: '2026-12-07', studentId: 'a', status: 'present', source: 'kiosk', at: 20 });
  assert.equal(repeat.result, 'unchanged');
  assert.equal(repeat.marks, saved.marks);
  marks = applyAttendanceMark({}, { day: '2026-12-07', studentId: 'a', status: 'late', source: 'staff', at: 5 }).marks;
  const blocked = applyAttendanceMark(marks, { day: '2026-12-07', studentId: 'a', status: 'present', source: 'kiosk', at: 30 });
  assert.equal(blocked.result, 'blocked');
  assert.equal(blocked.marks, marks);
  assert.equal(applyAttendanceMark(marks, { day: '2026-12-07', studentId: 'a', status: 'absent', source: 'kiosk', at: 30 }).result, 'invalid');
});

test('name recall accepts one clear student and refuses a close pair', () => {
  assert.deepEqual(recallStudent([{ id: 'a', name: 'Asha Nayak', roll: '12', score: 0.83 }]), { id: 'a', name: 'Asha Nayak', roll: '12' });
  assert.equal(recallStudent([{ id: 'a', name: 'Asha Nayak', roll: '12', score: MATCH_COSINE - 0.01 }]), null);
  assert.equal(recallStudent([
    { id: 'a', name: 'Asha Nayak', roll: '12', score: 0.84 },
    { id: 'b', name: 'Neel Das', roll: '13', score: 0.84 - RECALL_MARGIN + 0.01 },
  ]), null);
  assert.deepEqual(recallStudent([
    { id: 'b', name: 'Neel Das', roll: '13', score: 0.5 },
    { id: 'a', name: 'Asha Nayak', roll: '12', score: 0.7 },
  ]), { id: 'a', name: 'Asha Nayak', roll: '12' });
});

test('face alignment and detection keep one clear face', () => {
  const map = fitSimilarity(FACE_TEMPLATE, FACE_TEMPLATE);
  assert.ok(Math.abs(map.p - 1) < 1e-6 && Math.abs(map.q) < 1e-6);
  const left = new Array(128).fill(0); left[0] = 1;
  const right = new Array(128).fill(0); right[1] = 1;
  assert.equal(cosine(left, left), 1);
  assert.ok(cosine(left, right) < 0.363);
  const count = 40 * 40;
  const cls = new Float32Array(count); const objectness = new Float32Array(count);
  const boxes = new Float32Array(count * 4); const points = new Float32Array(count * 10);
  cls[3] = 1; objectness[3] = 1; cls[8] = 1; objectness[8] = 0.9;
  const tensor = (name, channels, data) => ({ name, dims: [1, count, channels], data });
  const grid = stride => {
    const cells = (320 / stride) ** 2;
    return [
      tensor(`cls_${stride}`, 1, new Float32Array(cells)), tensor(`obj_${stride}`, 1, new Float32Array(cells)),
      tensor(`bbox_${stride}`, 4, new Float32Array(cells * 4)), tensor(`kps_${stride}`, 10, new Float32Array(cells * 10)),
    ];
  };
  const faces = decodeDetections([
    tensor('cls_8', 1, cls), tensor('obj_8', 1, objectness), tensor('bbox_8', 4, boxes), tensor('kps_8', 10, points),
    ...grid(16), ...grid(32),
  ], { width: 320, height: 320 });
  assert.equal(faces.length, 2);
  assert.equal(nonMaximumSuppression([
    { score: 0.95, x: 0, y: 0, width: 40, height: 40 },
    { score: 0.9, x: 2, y: 2, width: 40, height: 40 },
  ]).length, 1);
});
