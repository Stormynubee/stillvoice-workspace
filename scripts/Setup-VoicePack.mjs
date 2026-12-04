import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../desktop/voice-model.json' with { type: 'json' };

const directory = fileURLToPath(new URL('../resources/voice/' + manifest.directory + '/', import.meta.url));
await mkdir(directory, { recursive: true });
const sha256 = content => createHash('sha256').update(content).digest('hex');

await Promise.all(Object.entries(manifest.files).map(async ([file, expected]) => {
  const destination = join(directory, file);
  const present = await readFile(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (present && sha256(present) === expected) return;
  const response = await fetch(manifest.repository + '/resolve/' + manifest.revision + '/' + file,
    { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error('Could not download ' + file + ' (HTTP ' + response.status + ').');
  const content = Buffer.from(await response.arrayBuffer());
  if (sha256(content) !== expected) throw new Error('Checksum mismatch for ' + file + '.');
  const temporary = destination + '.download-' + process.pid;
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    await rename(temporary, destination);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}));
console.log('Verified local English command pack in ' + directory);
