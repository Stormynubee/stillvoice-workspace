import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const executables = new Set(['stillvoice-workspace', 'chrome-sandbox', 'chrome_crashpad_handler', 'whisper-cli']);

function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  return (left[0] - right[0]) || (left[1] - right[1]) || ((left[2] ?? 0) - (right[2] ?? 0));
}

export function glibcVersionNeeded(versionInfo) {
  const needs = versionInfo.indexOf('Version needs section');
  if (needs < 0) return undefined;
  const versions = [...versionInfo.slice(needs).matchAll(/\bName: GLIBC_(\d+\.\d+(?:\.\d+)?)\b/g)].map(match => match[1]);
  return versions.sort(compareVersions).at(-1);
}

async function readVersionInfo(file) {
  const { stdout } = await run('readelf', ['--wide', '--version-info', file], { env: { ...process.env, LC_ALL: 'C' } });
  return stdout;
}

export async function verifyLinuxAbi(packageDir, glibcFloor, read = readVersionInfo) {
  const entries = await readdir(packageDir, { recursive: true, withFileTypes: true });
  const binaries = entries.filter(entry => entry.isFile() &&
    (executables.has(entry.name) || /(?:\.node|\.so(?:\.\d+)*)$/.test(entry.name)));
  for (const entry of binaries) {
    const file = join(entry.parentPath, entry.name);
    const required = glibcVersionNeeded(await read(file));
    if (required && compareVersions(required, glibcFloor) > 0) {
      throw new Error(relative(packageDir, file) + ' requires glibc ' + required + ' but this package declares ' + glibcFloor +
        '. Rebuild its native files on the target baseline.');
    }
  }
}
