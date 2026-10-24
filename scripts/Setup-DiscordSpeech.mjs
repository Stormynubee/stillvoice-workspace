import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DISCORD_SPEECH_MODEL as model, discordSpeechModelPath } from '../desktop/study-voice-model.mjs';

const destination = discordSpeechModelPath();
const present = await stat(destination).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
if (present?.isFile() && present.size === model.bytes) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(destination)) hash.update(chunk);
  if (hash.digest('hex') === model.sha256) {
    console.log('Verified existing Discord speech model (Whisper Small English).');
    process.exit(0);
  }
}

await mkdir(dirname(destination), { recursive: true });
const temporary = `${destination}.${randomUUID()}.download`;
const signal = AbortSignal.timeout(240_000);
try {
  console.log('Downloading Whisper Small English for local Discord voice notes (190 MB)…');
  const response = await fetch(model.url, { signal });
  if (!response.ok || !response.body) throw Error(`Discord speech model download failed (HTTP ${response.status}).`);
  const hash = createHash('sha256');
  let bytes = 0;
  const verify = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > model.bytes) return callback(Error('Discord speech model exceeded its expected size.'));
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), verify, createWriteStream(temporary, { flags: 'wx' }), { signal });
  if (bytes !== model.bytes || hash.digest('hex') !== model.sha256) throw Error('Discord speech model checksum did not match.');
  await rename(temporary, destination);
  console.log('Installed verified Discord speech model (Whisper Small English).');
} finally {
  await rm(temporary, { force: true });
}
