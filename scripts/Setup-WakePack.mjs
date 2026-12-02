import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pack from '../desktop/wake-model.json' with { type: 'json' };

const destination = fileURLToPath(new URL('../resources/voice/' + pack.directory + '/', import.meta.url));
const archiveDir = await mkdtemp(join(tmpdir(), 'stillvoice-wake-pack-'));
const archive = join(archiveDir, 'wake.tar.bz2');
const hash = data => createHash('sha256').update(data).digest('hex');
const tar = promisify(execFile);

async function writeVerified(file, data) {
  const output = join(destination, file);
  const partial = output + '.download-' + process.pid;
  try {
    await writeFile(partial, data, { flag: 'wx' });
    await rename(partial, output);
  } finally {
    await unlink(partial).catch(() => {});
  }
}

try {
  await mkdir(destination, { recursive: true });
  const havePack = (await Promise.all(Object.entries(pack.files).map(async ([file, expected]) => {
    const present = await readFile(join(destination, file)).catch(() => null);
    return present && hash(present) === expected;
  }))).every(Boolean);
  if (!havePack) {
    const response = await fetch(pack.archive, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error('Wake pack download failed (HTTP ' + response.status + ').');
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length !== pack.bytes || hash(data) !== pack.archiveSha256) throw new Error('Wake pack archive failed verification.');
    await writeFile(archive, data, { flag: 'wx' });
    for (const [name, expected] of Object.entries(pack.files)) {
      const { stdout } = await tar('tar', ['-xOf', archive, pack.directory + '/' + name], {
        encoding: 'buffer', maxBuffer: 8_000_000, windowsHide: true,
      });
      if (hash(stdout) !== expected) throw new Error('Wake pack checksum mismatch for ' + name);
      await writeVerified(name, stdout);
    }
  }
  await writeVerified('stillvoice-keyword.txt', pack.keyword + '\n');
  console.log('Verified local StillVoice wake pack in ' + destination);
} finally {
  await unlink(archive).catch(() => {});
  await rmdir(archiveDir);
}
