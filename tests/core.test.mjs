import assert from 'node:assert/strict';
import test from 'node:test';

async function core() {
  try {
    return await import('../src/core/workspace.mjs');
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND') assert.fail('The workspace state module is still missing');
    throw error;
  }
}

test('the active draft replaces a saved selection and undo restores its exact range', async () => {
  const { createInitialState, editDocument } = await core();
  let state = createInitialState();
  const id = state.activeDraftId;
  const original = state.drafts.find(draft => draft.id === id);
  state = editDocument(state, { type: 'select', start: 0, end: 3 });
  state = editDocument(state, { type: 'insert', text: 'Our' });
  const edited = state.drafts.find(draft => draft.id === id);
  assert.equal(edited.body, 'Our' + original.body.slice(3));
  assert.equal(edited.selectionStart, 3);
  assert.equal(edited.revision, 1);
  state = editDocument(state, { type: 'undo' });
  assert.equal(state.drafts[0].body, original.body);
  assert.deepEqual([state.drafts[0].selectionStart, state.drafts[0].selectionEnd], [0, 3]);
});

test('backspace removes a user-perceived Unicode character', async () => {
  const { createInitialState, editDocument } = await core();
  let state = editDocument(createInitialState(), { type: 'replace', body: 'A👩‍🔬', start: 6, end: 6 });
  state = editDocument(state, { type: 'backspace' });
  assert.equal(state.drafts[0].body, 'A');
});

test('the focus deadline survives backgrounding and completes each of four sessions only once', async () => {
  const { defaultFocus, focusAction, remainingMs } = await core();
  let focus = defaultFocus();
  let now = 10_000;
  for (let round = 1; round <= 4; round++) {
    focus = focusAction(focus, 'start', now);
    assert.equal(remainingMs(focus, now), 25 * 60_000);
    now += 25 * 60_000 + 500;
    focus = focusAction(focus, 'tick', now);
    focus = focusAction(focus, 'tick', now + 500);
    assert.equal(focus.completed, round);
    assert.equal(focus.status, 'finished');
    focus = focusAction(focus, 'next', now);
    assert.equal(focus.phase, round === 4 ? 'long-break' : 'break');
    if (round < 4) {
      focus = focusAction(focus, 'start', now);
      focus = focusAction(focus, 'skip', now + 100);
    }
    now += 1000;
  }
  assert.equal(focus.durationMs, 15 * 60_000);
});

test('the timer preserves remaining time while paused and skip does not count as work', async () => {
  const { defaultFocus, focusAction, remainingMs } = await core();
  let focus = focusAction(defaultFocus(), 'start', 1000);
  focus = focusAction(focus, 'pause', 4000);
  assert.equal(remainingMs(focus, 40_000), 25 * 60_000 - 3000);
  focus = focusAction(focus, 'start', 45_000);
  assert.equal(remainingMs(focus, 46_000), 25 * 60_000 - 4000);
  focus = focusAction(focus, 'skip', 47_000);
  assert.equal(focus.completed, 0);
});

test('all promised apps appear once in the searchable registry', async () => {
  const { apps, searchApps } = await core();
  assert.equal(new Set(apps.map(app => app.id)).size, 31);
  assert.deepEqual(searchApps('affect').map(app => app.id), ['affect']);
  assert.deepEqual(searchApps('terminal').map(app => app.id), ['terminal']);
  assert.deepEqual(searchApps('lab').map(app => app.id), ['lab']);
  assert.equal(searchApps('PDF')[0].id, 'reader');
});
