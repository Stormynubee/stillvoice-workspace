import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import manifest from '../desktop/attendance-models.json' with { type: 'json' };

const directory = fileURLToPath(new URL('../resources/attendance/', import.meta.url));
await mkdir(directory, { recursive: true });

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

for (const spec of Object.values(manifest)) {
  const destination = join(directory, spec.file);
  const present = await stat(destination).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (present?.isFile() && present.size === spec.bytes && await sha256(destination) === spec.sha256) continue;
  const temporary = `${destination}.download`;
  const response = await fetch(spec.url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`Could not download ${spec.file}.`);
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: 'w' }));
    if ((await stat(temporary)).size !== spec.bytes || await sha256(temporary) !== spec.sha256) throw new Error(`${spec.file} checksum did not match.`);
    await rename(temporary, destination);
  } finally { await rm(temporary, { force: true }).catch(() => {}); }
}
const licenses = await Promise.all([
  readFile(new URL('../resources/attendance/LICENSE-yunet.txt', import.meta.url), 'utf8').catch(() => ''),
  readFile(new URL('../resources/attendance/LICENSE-sface.txt', import.meta.url), 'utf8').catch(() => ''),
]);
if (!licenses[0].includes('MIT License') || !licenses[1].includes('Apache License')) {
  throw new Error('Attendance model license notices are missing.');
}
console.log('Verified local YuNet and SFace attendance models.');
