import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../desktop/affect-models.json' with { type: 'json' };

const root = fileURLToPath(new URL('../resources/affect/', import.meta.url));
const sha256 = content => createHash('sha256').update(content).digest('hex');

await Promise.all(Object.entries(manifest.files).map(async ([file, spec]) => {
  if (!/^[a-f0-9]{64}$/.test(spec.sha256)) throw new Error('Missing checksum for ' + file + '.');
  const destination = join(root, file);
  await mkdir(dirname(destination), { recursive: true });
  const present = await readFile(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (present && sha256(present) === spec.sha256) return;
  const response = await fetch(spec.url, { signal: AbortSignal.timeout(300_000), redirect: 'follow' });
  if (!response.ok) throw new Error('Could not download ' + file + ' (HTTP ' + response.status + ').');
  const content = Buffer.from(await response.arrayBuffer());
  if (sha256(content) !== spec.sha256) throw new Error('Checksum mismatch for ' + file + '.');
  const temporary = destination + '.download-' + process.pid;
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    await rename(temporary, destination);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}));
console.log('Verified local affect packs in ' + root);
