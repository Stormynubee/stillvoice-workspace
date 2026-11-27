import assert from 'node:assert/strict';
import test from 'node:test';
import { createVoiceService } from '../desktop/voice.mjs';

test('fallback voice recognition accepts bounded WAV only and is single flight', async () => {
  let finish;
  let calls = 0;
  const fallback = {
    available: () => true,
    transcribe: () => {
      calls += 1;
      return new Promise(resolve => { finish = resolve; });
    },
  };
  const voice = createVoiceService({ resourceDir: 'absent', fallback });
  assert.equal(voice.available(), true);
  await assert.rejects(voice.recognize(new ArrayBuffer(46)), /WAV/);
  const audio = Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000100', 'hex');
  const pending = voice.recognize(audio);
  await assert.rejects(voice.recognize(audio), /already/i);
  finish({ text: 'Open Write.' });
  assert.deepEqual(await pending, { text: 'Open Write.' });
  assert.equal(calls, 1);
});
