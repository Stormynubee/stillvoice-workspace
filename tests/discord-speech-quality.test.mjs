import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { createSpeechService } from '../desktop/speech.mjs';
import { DISCORD_SPEECH_MODEL } from '../desktop/study-voice-model.mjs';

function wav() {
  const buffer = Buffer.alloc(46);
  buffer.write('RIFF');
  buffer.writeUInt32LE(38, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(2, 40);
  return buffer;
}

test('only Discord voice uses the enhanced installed model and it falls back to Tiny when absent', async t => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'stillvoice-discord-speech-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const used = [];
  let enhanced = false;
  const service = createSpeechService({
    resourceDir: tempRoot,
    tempRoot,
    installed: (path, expectedBytes) => basename(path) !== DISCORD_SPEECH_MODEL.file ||
      enhanced && expectedBytes === DISCORD_SPEECH_MODEL.bytes,
    async launch(_program, args, options) {
      used.push(basename(args[args.indexOf('-m') + 1]));
      assert.equal(options.shell, false);
      assert.deepEqual(await readFile(args[args.indexOf('-f') + 1]), wav());
      await writeFile(args[args.indexOf('-of') + 1] + '.txt', 'Start a ten-minute focus timer.');
    },
  });
  assert.equal(service.discordSpeechEnhanced(), false);
  await service.transcribe(wav(), { profile: 'discord' });
  enhanced = true;
  assert.equal(service.discordSpeechEnhanced(), true);
  assert.equal(service.available('discord'), true);
  assert.equal((await service.transcribe(wav(), { profile: 'discord' })).text, 'Start a ten-minute focus timer.');
  await service.transcribe(wav());
  assert.deepEqual(used, ['ggml-tiny.en.bin', DISCORD_SPEECH_MODEL.file, 'ggml-tiny.en.bin']);
});
