import assert from 'node:assert/strict';
import test from 'node:test';
import { glibcVersionNeeded, verifyLinuxAbi } from '../scripts/verify-linux-abi.mjs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const versionInfo = (...versions) => versions.map(version => '  Name: GLIBC_' + version + '  Flags: none').join('\n');
const requirements = (...versions) => "Version needs section '.gnu.version_r' contains 1 entry:\n" + versionInfo(...versions);

test('reads the highest numeric GLIBC requirement, ignoring definitions and unrelated namespaces', () => {
  const definitions = "Version definition section '.gnu.version_d' contains 1 entry:\n" + versionInfo('2.99');
  assert.equal(glibcVersionNeeded(definitions + '\n' + requirements('2.9', '2.2.5', '2.39') + '\n  Name: GLIBCXX_3.4.32'), '2.39');
  assert.equal(glibcVersionNeeded(definitions), undefined);
});

test('rejects a bundled native addon newer than the package glibc floor', async () => {
  const temporaryRoot = resolve(tmpdir());
  const packageDir = await mkdtemp(join(temporaryRoot, 'stillvoice-abi-'));
  try {
    const addon = join(packageDir, 'resources', 'terminal', 'pty.node');
    await mkdir(join(packageDir, 'resources', 'terminal'), { recursive: true });
    await writeFile(addon, '');
    await assert.rejects(verifyLinuxAbi(packageDir, '2.39', async () => requirements('2.42')), /pty\.node.*2\.42.*2\.39/u);
    await verifyLinuxAbi(packageDir, '2.39', async () => requirements('2.2.5', '2.39'));
  } finally {
    if (dirname(packageDir) === temporaryRoot) await rm(packageDir, { recursive: true, force: true });
  }
});
