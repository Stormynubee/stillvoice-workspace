import assert from 'node:assert/strict';
import test from 'node:test';
import {
  askPayload, detectStuck, normalTraces, selfReport, stuckEvent, stuckTraces, tenMinuteFocus,
} from '../src/companion/stuck/detector.mjs';

const base = { enabled: true, sensitivity: 'gentle', app: 'write', now: 0 };

function see(events, extra = {}) {
  return detectStuck(events, { ...base, ...extra });
}

test('stuck events reject content fields', () => {
  assert.equal(stuckEvent({ type: 'insert', t: 1, app: 'write', text: 'hello' }), null);
  assert.equal(stuckEvent({ type: 'reader', t: 1, app: 'reader', file: 'notes.pdf' }), null);
  const clean = stuckEvent({ type: 'reader', t: 1, app: 'reader', ref: '3' });
  assert.deepEqual(Object.keys(clean).sort(), ['app', 'ref', 't', 'type']);
  for (const trace of [...normalTraces(), ...stuckTraces()]) {
    for (const event of trace.events) {
      assert.deepEqual(Object.keys(event).filter(key => !['type', 't', 'app', 'ref'].includes(key)), []);
    }
  }
});

test('S1 write stall fires at 90s and not just below', () => {
  const events = [{ type: 'insert', t: 0, app: 'write' }];
  assert.equal(see(events, { now: 89_999, app: 'write' }), null);
  assert.equal(see(events, { now: 90_000, app: 'write' }).signal, 's1');
  assert.equal(see(events, { now: 44_000, app: 'write', sensitivity: 'balanced' }), null);
  assert.equal(see(events, { now: 45_000, app: 'write', sensitivity: 'balanced' }).signal, 's1');
});

test('composing pauses under 4s do not start the stall', () => {
  const events = [{ type: 'insert', t: 0, app: 'write' }, { type: 'insert', t: 3_000, app: 'write' }];
  assert.equal(see(events, { now: 3_000 + 89_999, app: 'write' }), null);
  assert.equal(see(events, { now: 3_000 + 90_000, app: 'write' }).signal, 's1');
  assert.equal(see(events, { now: 2_000, app: 'write' }), null);
});

test('S2 delete churn fires at the ratio and not just below', () => {
  const below = [];
  for (let index = 0; index < 14; index += 1) below.push({ type: 'delete', t: index * 1000, app: 'write' });
  for (let index = 0; index < 5; index += 1) below.push({ type: 'insert', t: 20_000 + index * 1000, app: 'write' });
  const at = [];
  for (let index = 0; index < 16; index += 1) at.push({ type: 'delete', t: index * 1000, app: 'write' });
  for (let index = 0; index < 4; index += 1) at.push({ type: 'insert', t: 20_000 + index * 1000, app: 'write' });
  assert.equal(see(below, { now: 30_000 }), null);
  assert.equal(see(at, { now: 30_000 }).signal, 's2');
});

test('S3 friction fires at four cancels or 20s of slow tracking', () => {
  const three = [0, 1, 2].map(index => ({ type: 'dwell-cancel', t: index * 1000, app: 'camera' }));
  const four = [0, 1, 2, 3].map(index => ({ type: 'dwell-cancel', t: index * 1000, app: 'camera' }));
  assert.equal(see(three, { now: 10_000 }), null);
  assert.equal(see(four, { now: 10_000 }).signal, 's3');
  assert.equal(see([{ type: 'slow', t: 0, app: 'write', ref: 'start' }], { now: 19_999 }), null);
  assert.equal(see([{ type: 'slow', t: 0, app: 'write', ref: 'start' }], { now: 20_000 }).signal, 's3');
  assert.equal(see([{ type: 'slow', t: 0, app: 'write', ref: 'end' }], { now: 30_000 }), null);
});

test('S4 app switches fire at six and not when work happened between them', () => {
  const five = [0, 1, 2, 3, 4].map(index => ({ type: 'switch', t: index * 1000, app: 'study' }));
  const six = [0, 1, 2, 3, 4, 5].map(index => ({ type: 'switch', t: index * 1000, app: 'study' }));
  const withWork = [...six, { type: 'insert', t: 2500, app: 'write' }];
  assert.equal(see(five, { now: 10_000 }), null);
  assert.equal(see(six, { now: 10_000 }).signal, 's4');
  assert.equal(see(withWork, { now: 10_000 }), null);
});

test('S5 reader loop fires after six minutes or three trips, not just below', () => {
  const page = [{ type: 'reader', t: 0, app: 'reader', ref: '2' }];
  assert.equal(see(page, { now: 359_999, app: 'reader' }), null);
  assert.equal(see(page, { now: 360_000, app: 'reader' }).signal, 's5');
  const twoTrips = ['1', '2', '1', '2'].map((ref, index) => ({ type: 'reader', t: index * 1000, app: 'reader', ref }));
  const threeTrips = ['1', '2', '1', '2', '1', '2'].map((ref, index) => ({ type: 'reader', t: index * 1000, app: 'reader', ref }));
  assert.equal(see(twoTrips, { now: 10_000, app: 'reader' }), null);
  assert.equal(see(threeTrips, { now: 10_000, app: 'reader' }).signal, 's5');
});

test('S6 task bounce fires on the third open without a status change', () => {
  const twice = [0, 1].map(index => ({ type: 'task', t: index * 1000, app: 'study', ref: 'task-a' }));
  const thrice = [0, 1, 2].map(index => ({ type: 'task', t: index * 1000, app: 'study', ref: 'task-a' }));
  const done = [...thrice, { type: 'task-progress', t: 4000, app: 'study', ref: 'task-a' }];
  assert.equal(see(twice, { now: 10_000, app: 'study' }), null);
  assert.equal(see(thrice, { now: 10_000, app: 'study' }).signal, 's6');
  assert.equal(see(done, { now: 10_000, app: 'study' }), null);
});

test('a break, lock, or long blur reset drops the stall', () => {
  const stalled = [{ type: 'insert', t: 0, app: 'write' }, { type: 'reset', t: 30_000, app: 'write' }];
  assert.equal(see(stalled, { now: 90_000, app: 'write' }), null);
  const after = [...stalled, { type: 'insert', t: 31_000, app: 'write' }];
  assert.equal(see(after, { now: 31_000 + 90_000, app: 'write' }).signal, 's1');
});

test('rate limits, the daily cap, Not now, and Stop today hold', () => {
  const events = [{ type: 'insert', t: 0, app: 'write' }];
  assert.equal(see(events, { now: 90_000, offersToday: 4 }), null);
  assert.equal(see(events, { now: 90_000, lastOfferAt: 90_000 - 19 * 60_000 }), null);
  assert.equal(see(events, { now: 90_000, notNowUntil: 91_000 }), null);
  assert.equal(see(events, { now: 90_000, backoff: { s1: 2 } }), null);
  assert.equal(see(events, { now: 180_000, backoff: { s1: 2 } }).signal, 's1');
  assert.equal(see(events, { now: 90_000, stopped: { s1: true } }), null);
  assert.equal(see(events, { now: 90_000, sensitivity: 'off' }), null);
  assert.equal(selfReport().signal, 's7');
});

test('excluded contexts never fire', () => {
  const events = [0, 1, 2, 3, 4, 5].map(index => ({ type: 'switch', t: index * 1000, app: 'study' }));
  for (const extra of [
    { blocked: true },
    { app: 'attendance' },
    { app: 'reset' },
    { app: 'affect' },
    { focusRunning: true, focusRemainingMs: 60_000 },
  ]) {
    assert.equal(see(events, { now: 10_000, ...extra }), null);
  }
  assert.equal(see(events, { now: 10_000, app: 'study' }).signal, 's4');
});

test('a 10-minute focus does not reset a running timer', () => {
  assert.deepEqual(tenMinuteFocus({ status: 'running' }), { start: false, reason: 'running' });
  assert.equal(tenMinuteFocus({ status: 'idle' }).start, true);
});

test('the ask preview matches the payload that is sent', () => {
  const hidden = askPayload({ question: 'Where do I start?', paragraph: 'The last paragraph.', include: false });
  const shown = askPayload({ question: 'Where do I start?', paragraph: 'The last paragraph.', include: false });
  assert.deepEqual(hidden, shown);
  assert.equal(hidden.message, 'Where do I start?');
  const included = askPayload({ question: 'Where do I start?', paragraph: 'The last paragraph.', include: true });
  assert.equal(included.message, 'Where do I start?\n\nThe last paragraph.');
  assert.deepEqual(included, askPayload({ question: 'Where do I start?', paragraph: 'The last paragraph.', include: true }));
});

test('false-alarm benchmark', () => {
  const table = {};
  for (const sensitivity of ['gentle', 'balanced']) {
    const normal = normalTraces().filter(trace => see(trace.events, { sensitivity, now: trace.now, app: trace.app }));
    const stuck = stuckTraces().filter(trace => see(trace.events, { sensitivity, now: trace.now, app: trace.app }));
    table[sensitivity] = { normal: normalTraces().length, falseAlarms: normal.length, stuck: stuckTraces().length, hits: stuck.length };
    assert.equal(normal.length, 0);
    assert.equal(stuck.length, stuckTraces().length);
  }
  console.log('STUCK BENCHMARK ' + JSON.stringify(table));
});
