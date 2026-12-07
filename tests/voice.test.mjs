import assert from 'node:assert/strict';
import test from 'node:test';
import { voiceCommand } from '../src/core/voice-commands.mjs';

test('voice commands resolve only complete phrases to known app actions', () => {
  assert.deepEqual(voiceCommand('Open Write.'), { kind: 'open-app', appId: 'write' });
  assert.deepEqual(voiceCommand('Open right.'), { kind: 'open-app', appId: 'write' });
  assert.deepEqual(voiceCommand('open my assignments'), { kind: 'open-app', appId: 'assignments' });
  assert.deepEqual(voiceCommand('Open Quill.'), { kind: 'open-assistant' });
  assert.deepEqual(voiceCommand('Start a twenty-five minute focus timer.'), { kind: 'start-focus', minutes: 25 });
  assert.deepEqual(voiceCommand('Start a 25-minute focus timer'), { kind: 'start-focus', minutes: 25 });
  assert.deepEqual(voiceCommand('Start at 25 minute focus timer.'), { kind: 'start-focus', minutes: 25 });
  assert.deepEqual(voiceCommand('START AT TWENTY FIVE MINUTE FOCUS TIMEER'), { kind: 'start-focus', minutes: 25 });
  assert.deepEqual(voiceCommand('pause timer'), { kind: 'pause-focus' });
  for (const text of ['please open', 'open Write and Recorder', 'delete this file', 'start a 350 minute focus timer', 'open https://example.com']) {
    assert.equal(voiceCommand(text), null, text);
  }
});

test('editing, microphone and accessibility commands map to named workspace actions', () => {
  assert.deepEqual(voiceCommand('undo last edit'), { kind: 'undo-draft' });
  assert.deepEqual(voiceCommand('start dictation'), { kind: 'start-dictation' });
  assert.deepEqual(voiceCommand('insert transcript'), { kind: 'insert-transcript' });
  assert.deepEqual(voiceCommand('discard transcript'), { kind: 'discard-transcript' });
  assert.deepEqual(voiceCommand('pause camera'), { kind: 'pause-camera' });
  assert.deepEqual(voiceCommand('mute microphone'), { kind: 'mute-mic' });
  assert.deepEqual(voiceCommand('lower volume'), { kind: 'change-volume', direction: -1 });
  assert.deepEqual(voiceCommand('increase text size'), { kind: 'large-text' });
  assert.equal(voiceCommand('please edit and then delete this draft'), null);
});

test('subject navigation has its own action and preserves existing resume aliases', () => {
  assert.deepEqual(voiceCommand('Open Journal'), { kind: 'open-app', appId: 'journal' });
  assert.deepEqual(voiceCommand('Resume subject Pre-Calculus.'), { kind: 'resume-subject', subject: 'pre calculus' });
  assert.deepEqual(voiceCommand('Resume Biology'), { kind: 'resume-subject', subject: 'biology' });
  assert.deepEqual(voiceCommand('Resume timer'), { kind: 'resume-focus' });
});

test('numbered voice navigation accepts whole bounded commands', () => {
  assert.deepEqual(voiceCommand('Show numbers.'), { kind: 'show-numbers' });
  assert.deepEqual(voiceCommand('Select number twenty-four'), { kind: 'select-number', number: 24 });
  assert.deepEqual(voiceCommand('Select 8'), { kind: 'select-number', number: 8 });
  assert.deepEqual(voiceCommand('Scroll down'), { kind: 'scroll', direction: 1 });
  assert.deepEqual(voiceCommand('Previous page'), { kind: 'reader-page', direction: -1 });
  assert.deepEqual(voiceCommand('Choose number eight'), { kind: 'select-number', number: 8 });
  assert.equal(voiceCommand('Choose number eve'), null);
  assert.deepEqual(voiceCommand('Go back'), { kind: 'go-back' });
  for (const value of ['Select 0', 'Select 25', 'Select 2 and 3', 'Select a shell command']) {
    assert.equal(voiceCommand(value), null);
  }
});
