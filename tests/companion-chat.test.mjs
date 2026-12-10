import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStudyInput } from '../src/core/study-bridge.mjs';
import {
  companionAiReply, companionChatCommand, nudgeAllowed, phoneCompanionView, queueOffline,
} from '../src/companion/chat/commands.mjs';

const practice = [
  'Open Study',
  'Create a Science task: Review chapter 3',
  'Save a Science note as a task: Compare evaporation',
  'Start a 10-minute focus timer',
];

test('practice lines still parse and companion commands do not become study actions', () => {
  assert.equal(parseStudyInput(practice[0]).action.view, 'study');
  assert.equal(parseStudyInput(practice[1]).action.title, 'Review chapter 3');
  assert.equal(parseStudyInput(practice[2]).action.kind, 'capture');
  assert.equal(parseStudyInput(practice[3]).action.minutes, 10);
  assert.equal(parseStudyInput('!pet'), null);
  assert.equal(companionChatCommand('!confirm'), null);
  assert.equal(companionChatCommand('/edit new text', { prefix: '/' }), null);
});

test('companion chat commands, groups, wim, safety, and the hourly limit', () => {
  assert.match(companionChatCommand('!pet').text, /here/);
  assert.match(companionChatCommand('!breathe wim').text, /only on the PC/);
  assert.match(companionChatCommand('!breathe box').text, /4/);
  assert.match(companionChatCommand('!toomuch').text, /see/);
  assert.match(companionChatCommand('!quiet').text, /Undo|undo/);
  assert.equal(companionChatCommand('!stuck').options, 3);
  assert.equal(companionChatCommand('!pet', { group: true }).text.includes('private'), true);
  const unsafe = companionAiReply({ message: 'want to die', ai: true, unsafe: true, modelText: '{"action":"power"}' });
  assert.match(unsafe.text, /14416/);
  assert.equal(unsafe.saved, false);
  const off = companionAiReply({ message: 'hello', ai: false, modelText: '{"action":"snap"}' });
  assert.equal(off.text.includes('action'), false);
  const on = companionAiReply({ message: 'hello', ai: true, modelText: 'Here. {"action":"snap"}' });
  assert.equal(on.actions, 0);
  assert.equal(on.text.includes('snap'), false);
  let recent = [];
  for (let index = 0; index < 20; index += 1) recent = companionChatCommand('!pet', { at: 1_000, recent }).recent;
  assert.match(companionChatCommand('!pet', { at: 1_000, recent }).text, /paused/);
});

test('nudges stay quiet overnight and the phone view drops private fields', () => {
  const night = new Date(2026, 0, 1, 22, 0, 0).getTime();
  const day = new Date(2026, 0, 1, 10, 0, 0).getTime();
  assert.equal(nudgeAllowed({ enabled: true, sentToday: 0, at: night }), false);
  assert.equal(nudgeAllowed({ enabled: true, sentToday: 6, at: day }), false);
  assert.equal(nudgeAllowed({ enabled: true, sentToday: 1, at: day }), true);
  const view = phoneCompanionView({ name: 'Glow', memories: ['secret'], tasks: [{ title: 'Exam' }], drafts: ['essay'], attendance: [] });
  assert.equal(view.name, 'Glow');
  assert.equal(JSON.stringify(view).includes('secret'), false);
  assert.equal(JSON.stringify(view).includes('Exam'), false);
  assert.equal(queueOffline({ op: 'low-stim' }, 11 * 60_000, 0).expired, true);
});
