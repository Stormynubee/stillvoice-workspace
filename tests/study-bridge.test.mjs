import assert from 'node:assert/strict';
import test from 'node:test';
import { createStudyBridge, parseStudyInput } from '../src/core/study-bridge.mjs';
import { createInitialState, draftOf } from '../src/core/workspace.mjs';
import { studyRequest } from '../server/study-wire.mjs';

const demo = 'Save this as a Science note: Compare shade and sunlight. Make it a task and start a ten-minute focus session.';
const intent = (type, fields) => ({ v: 1, type, ...fields });
const propose = text => intent('propose', { text });

function fixture(options = {}) {
  let state = createInitialState();
  let at = 30_000;
  const views = [];
  const bridge = createStudyBridge({ state: () => state, save: next => { state = next; }, now: () => at, open: view => views.push(view), ...options });
  return { bridge, views, get state() { return state; }, set state(next) { state = next; }, tick(ms) { at += ms; } };
}

test('only allowlisted actions parse and separate notes stay literal', () => {
  assert.deepEqual(parseStudyInput(demo), {
    action: { kind: 'capture', course: 'Science', task: true, minutes: 10 },
    note: 'Compare shade and sunlight.',
  });
  assert.deepEqual(parseStudyInput('Save a Science note and make a task', 'Line 1\nLine 2.'), {
    action: { kind: 'capture', course: 'Science', task: true }, note: 'Line 1\nLine 2.',
  });
  assert.equal(parseStudyInput('Open Terminal'), null);
  assert.equal(parseStudyInput('Open Write and run an installer'), null);
  assert.equal(studyRequest(intent('propose', { action: { kind: 'open', view: 'terminal' } })), null);
  assert.equal(studyRequest(intent('propose', { action: { kind: 'capture', task: true, path: '../test' } })), null);
});

test('expanded commands match case-insensitively without folding the payload', () => {
  assert.deepEqual(parseStudyInput('cReAtE A Physical Science TASK: Review DNA: Chapter 3'), {
    action: { kind: 'task', course: 'Physical Science', title: 'Review DNA: Chapter 3' },
  });
  assert.deepEqual(parseStudyInput('sAvE A Science NOTE aS A tAsK: Compare UV.\nWrite Results.'), {
    action: { kind: 'capture', course: 'Science', task: true },
    note: 'Compare UV.\nWrite Results.',
  });
  assert.deepEqual(parseStudyInput('PAUSE THE FOCUS TIMER.'), { action: { kind: 'focus', operation: 'pause' } });
  assert.deepEqual(parseStudyInput('Resume FOCUS Timer'), { action: { kind: 'focus', operation: 'resume' } });
  assert.equal(parseStudyInput('Create a Science task: Too\nmany lines'), null);
});

test('Discord Instant can save and undo an unchanged standalone task without creating a draft', async () => {
  const app = fixture();
  const source = 'discord:one';
  const before = app.state;
  const request = propose('CREATE a Science TASK: Review DNA');
  const saved = await app.bridge.dispatch(source, request, { execution: 'instant' });
  assert.equal(saved.message, 'Study task saved.');
  assert.equal(app.bridge.view().preview, null);
  assert.equal(app.state.drafts, before.drafts);
  assert.deepEqual(app.state.tasks.slice(0, -1), before.tasks);
  assert.equal(app.state.tasks.at(-1).title, 'Review DNA');
  assert.equal(app.state.tasks.at(-1).draftId, null);
  assert.equal(app.state.focus, before.focus);
  const undo = intent('undo', { id: saved.undoId });
  assert.equal((await app.bridge.dispatch('discord:other', undo)).ok, false);
  assert.equal((await app.bridge.dispatch(source, undo)).ok, true);
  assert.deepEqual(app.state, before);
});

test('Review, explicit preview, Ask, and voice keep Discord actions pending; pending work blocks Instant', async () => {
  const app = fixture({ propose: () => assert.fail('Exact commands and native voice must not reach the provider') });
  const source = 'discord:one';
  const before = app.state;
  const task = propose('Create a task: Check the notes');
  for (const [request, context] of [
    [task, undefined],
    [propose('Open Focus'), { execution: 'review' }],
    [propose('Ask: Open Write'), { execution: 'instant' }],
    [propose('Open Study'), { execution: 'voice', transcript: 'Open Study.' }],
  ]) {
    const { preview } = await app.bridge.dispatch(source, request, context);
    assert.ok(preview);
    if (context?.execution === 'voice') assert.equal(preview.transcript, 'Open Study.');
    assert.equal((await app.bridge.dispatch(source, task, { execution: 'instant' })).error, 'pending');
    assert.equal(app.state, before);
    assert.deepEqual(app.views, []);
    assert.equal((await app.bridge.dispatch(source, intent('cancel', { id: preview.id }))).ok, true);
  }
  assert.equal((await app.bridge.dispatch(source, propose('Ask: Open Study'), { execution: 'voice' })).ok, false);
  const { preview } = await app.bridge.dispatch(source, propose('Open Write'), { execution: 'voice' });
  const revised = await app.bridge.dispatch('pc', intent('replace', { id: preview.id, text: 'Open Focus' }));
  assert.equal(revised.preview.transcript, 'Open Focus');
  assert.deepEqual(app.views, []);
  await app.bridge.dispatch(source, intent('confirm', { id: revised.preview.id }));
  assert.deepEqual(app.views, ['focus']);
});

test('Instant preserves a running timer and task undo refuses changes or Focus references', async () => {
  const app = fixture();
  const source = 'discord:one';
  const run = text => app.bridge.dispatch(source, propose(text), { execution: 'instant' });
  app.state = { ...app.state, focus: { ...app.state.focus, status: 'running', deadline: 120_000 } };
  const active = app.state.focus;
  assert.equal((await run(demo)).message, 'Note and linked Study task saved. The focus timer was not changed.');
  assert.equal(app.state.focus, active);
  const { undoId } = await run('Create a task: Review chapter 3');
  const task = app.state.tasks.at(-1);
  const original = app.state;
  app.state = { ...original, focus: { ...active, taskId: task.id } };
  assert.equal((await app.bridge.dispatch(source, intent('undo', { id: undoId }))).error, 'changed');
  app.state = { ...original, tasks: [...original.tasks.slice(0, -1), { ...task, completed: true }] };
  assert.equal((await app.bridge.dispatch(source, intent('undo', { id: undoId }))).error, 'changed');
  app.tick(100_000);
  assert.equal((await run('Pause Focus timer')).error, 'changed');
});

test('review does not save, approvals bind to a sender and exact preview, and linked save is undoable', async () => {
  const app = fixture();
  const before = app.state;
  const first = await app.bridge.dispatch('lan:one', propose(demo));
  assert.equal(app.state, before);
  assert.equal(app.bridge.viewFor('lan:two').preview, undefined);
  const revision = await app.bridge.dispatch('lan:one', intent('replace', { id: first.preview.id,
    action: { ...first.preview.action, title: 'Evaporation' }, note: 'Write a fair test.' }));
  assert.notEqual(revision.preview.id, first.preview.id);
  assert.equal((await app.bridge.dispatch('lan:one', intent('confirm', { id: first.preview.id }))).ok, false);
  assert.equal((await app.bridge.dispatch('lan:two', intent('confirm', { id: revision.preview.id }))).ok, false);
  const saved = await app.bridge.dispatch('lan:one', intent('confirm', { id: revision.preview.id }));
  assert.equal(saved.ok, true);
  assert.equal(draftOf(app.state).body, 'Write a fair test.');
  assert.equal(app.state.tasks.at(-1).draftId, draftOf(app.state).id);
  assert.equal(app.state.focus.deadline, 630_000);
  assert.equal((await app.bridge.dispatch('lan:one', intent('confirm', { id: revision.preview.id }))).ok, false);
  assert.equal((await app.bridge.dispatch('pc', intent('undo', { id: saved.undoId }))).ok, true);
  assert.deepEqual(app.state.tasks, before.tasks);
  assert.equal(app.state.activeDraftId, before.activeDraftId);
  assert.equal(app.state.focus.status, 'running');
});

test('lock, expiry, cancellation and disconnect stop stale previews', async () => {
  const app = fixture();
  const before = app.state;
  for (const invalidate of [
    () => app.tick(120_000),
    () => { app.bridge.setAvailable(false); app.bridge.setAvailable(true); },
    () => app.bridge.clear('lan:host'),
  ]) {
    const { preview } = await app.bridge.dispatch('lan:host', propose(demo));
    invalidate();
    assert.equal((await app.bridge.dispatch('lan:host', intent('confirm', { id: preview.id }))).ok, false);
  }
  const { preview } = await app.bridge.dispatch('lan:host', propose(demo));
  assert.equal((await app.bridge.dispatch('pc', intent('cancel', { id: preview.id }))).ok, true);
  assert.equal(app.state, before);
});

test('a running timer is preserved and changed captures cannot be undone', async () => {
  const app = fixture();
  const active = { ...app.state.focus, status: 'running', deadline: 456_000 };
  app.state = { ...app.state, focus: active };
  const { preview } = await app.bridge.dispatch('pc', propose(demo));
  const saved = await app.bridge.dispatch('pc', intent('confirm', { id: preview.id }));
  assert.equal(app.state.focus, active);
  assert.match(saved.message, /not changed/);
  app.state = { ...app.state, tasks: app.state.tasks.map(task => task.id === app.state.tasks.at(-1).id ? { ...task, completed: true } : task) };
  assert.equal((await app.bridge.dispatch('pc', intent('undo', { id: saved.undoId }))).ok, false);
});

test('cloud proposals only see explicit instructions, never apply without review, and are invalidated during flight', async () => {
  let finish;
  const calls = [];
  const app = fixture({ propose: text => { calls.push(text); return new Promise(resolve => { finish = resolve; }); } });
  await app.bridge.dispatch('pc', propose('Private note to keep local'));
  assert.deepEqual(calls, []);
  const first = app.bridge.dispatch('lan:pc', intent('propose', { text: 'Ask: make a science assignment', note: 'private' }));
  assert.deepEqual(calls, ['make a science assignment']);
  app.bridge.clear('lan:pc');
  finish({ kind: 'capture', task: true });
  assert.equal((await first).ok, false);
  assert.equal(app.bridge.view().preview, null);
});

test('exact navigation needs no provider; model navigation and outage cannot execute without review', async () => {
  const calls = [];
  const app = fixture({ propose(text) {
    calls.push(text);
    if (text === 'bring up my assignments') return { kind: 'open', view: 'study' };
    throw Error('offline');
  } });
  assert.equal(app.bridge.source(), null);
  const before = app.state;
  assert.equal((await app.bridge.dispatch('pc', propose('Ask: Open Write'))).ok, true);
  assert.deepEqual(calls, []);
  const proposed = await app.bridge.dispatch('pc', propose('Ask: bring up my assignments'));
  assert.deepEqual(app.views, ['write']);
  await app.bridge.dispatch('pc', intent('confirm', { id: proposed.preview.id }));
  assert.deepEqual(app.views, ['write', 'study']);
  const unavailable = await app.bridge.dispatch('pc', intent('propose', {
    text: 'Ask: make this a homework assignment', note: 'Private, stays local.',
  }));
  assert.equal(unavailable.ok, false);
  assert.match(unavailable.message, /Open Study/);
  assert.deepEqual(calls, ['bring up my assignments', 'make this a homework assignment']);
  assert.equal(app.bridge.view().preview, null);
  assert.equal(app.state, before);
});
