import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAttendanceHost } from '../desktop/attendance-host.mjs';

const roster = [
  { id: 'asha', name: 'Asha Nayak', className: '10A', roll: '12' },
  { id: 'neel', name: 'Neel Das', className: '10A', roll: '13' },
];

function image(marker) {
  const rgba = new Uint8Array(160 * 160 * 4);
  rgba[0] = marker;
  return { width: 160, height: 160, data: rgba.buffer };
}

async function hostFor(t) {
  const directory = await mkdtemp(join(tmpdir(), 'stillvoice-attendance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: text => Buffer.from(Buffer.from(text).map(value => value ^ 0x5a)),
    decryptString: bytes => Buffer.from(bytes).map(value => value ^ 0x5a).toString(),
  };
  const host = await createAttendanceHost({
    directory, safeStorage, today: () => '2026-12-07', platform: 'win32',
    async recognize(rgba) {
      if (rgba[0] === 9) return { faces: 2, embedding: null };
      if (!rgba[0]) return { faces: 0, embedding: null };
      const embedding = Array.from({ length: 128 }, (_, index) => index === rgba[0] - 1 ? 1 : 0);
      return { faces: 1, embedding };
    },
  });
  return { host, directory };
}

test('staff authorization, one-time migration, and kiosk checks do not overwrite or leak templates', async t => {
  const { host, directory } = await hostFor(t);
  assert.equal((await host.handle('kioskStart', { className: '10A', day: '2026-12-07' }, 'staff')).ok, false);
  assert.equal((await host.handle('setup', { passphrase: 'classroom' }, 'staff')).ok, true);
  await host.handle('lock', null, 'staff');
  assert.equal((await host.handle('unlock', { passphrase: 'wrong-pass' }, 'staff')).ok, false);
  assert.equal((await host.handle('unlock', { passphrase: 'classroom' }, 'staff')).ok, true);
  const synced = await host.handle('sync', {
    roster, attendance: { '2026-12-06': { asha: 'late', neel: 'present' } },
  }, 'staff');
  assert.equal(synced.marks['2026-12-06'].asha, 'late');
  await host.handle('sync', { roster, attendance: { '2026-12-06': { asha: 'absent' } } }, 'staff');
  assert.equal(host.status().marks['2026-12-06'].asha, 'late');

  const enrollment = await host.handle('enrollStart', { studentId: 'asha' }, 'staff');
  for (let count = 0; count < 3; count += 1) {
    assert.equal((await host.handle('enrollFrame', { enrollmentId: enrollment.enrollmentId, ...image(1) }, 'staff')).ok, true);
  }
  const enrolled = await host.handle('enrollFinish', { enrollmentId: enrollment.enrollmentId }, 'staff');
  assert.deepEqual(enrolled.enrolled, ['asha']);
  assert.equal(JSON.stringify(enrolled).includes('embedding'), false);
  const stored = await readFile(join(directory, 'attendance.json'), 'utf8');
  assert.equal(stored.includes('classroom'), false);
  assert.equal(stored.includes('"vector"'), false);

  assert.equal((await host.handle('kioskStart', { className: '10A', day: '2026-12-06' }, 'staff')).ok, false);
  assert.equal((await host.handle('kioskStart', { className: '10A', day: '2026-12-07' }, 'staff')).ok, true);
  assert.equal((await host.handle('unlock', { passphrase: 'classroom' }, 'kiosk')).ok, false);
  assert.equal((await host.handle('kioskBegin', { roll: '13' }, 'kiosk')).code, 'ask');
  const attempt = await host.handle('kioskBegin', { roll: '12' }, 'kiosk');
  const mismatch = await host.handle('kioskFrame', { attemptId: attempt.attemptId, ...image(2) }, 'kiosk');
  assert.equal(mismatch.code, 'guidance');
  assert.equal(host.status().marks['2026-12-07'], undefined);
  const matched = await host.handle('kioskFrame', { attemptId: attempt.attemptId, ...image(1) }, 'kiosk');
  assert.equal(matched.code, 'checked-in');
  assert.equal(matched.enrolled, undefined);
  const again = await host.handle('kioskBegin', { roll: '12' }, 'kiosk');
  assert.equal((await host.handle('kioskFrame', { attemptId: again.attemptId, ...image(1) }, 'kiosk')).code, 'already');
  assert.equal(Object.keys(host.status().marks['2026-12-07']).length, 1);

  const crowded = await host.handle('kioskBegin', { roll: '12' }, 'kiosk');
  assert.equal((await host.handle('kioskFrame', { attemptId: crowded.attemptId, ...image(9) }, 'kiosk')).message.includes('one person'), true);
  const neel = await host.handle('enrollStart', { studentId: 'neel' }, 'staff');
  for (let count = 0; count < 3; count += 1) await host.handle('enrollFrame', { enrollmentId: neel.enrollmentId, ...image(2) }, 'staff');
  await host.handle('enrollFinish', { enrollmentId: neel.enrollmentId }, 'staff');
  await host.handle('mark', { day: '2026-12-07', studentId: 'neel', status: 'late' }, 'staff');
  const late = await host.handle('kioskBegin', { roll: '13' }, 'kiosk');
  assert.equal((await host.handle('kioskFrame', { attemptId: late.attemptId, ...image(2) }, 'kiosk')).code, 'recorded');
  assert.equal(host.status().marks['2026-12-07'].neel, 'late');
  await host.handle('removeTemplate', { studentId: 'asha' }, 'staff');
  assert.equal((await host.handle('kioskBegin', { roll: '12' }, 'kiosk')).code, 'ask');
  assert.equal(host.status().marks['2026-12-07'].asha, 'present');
});
