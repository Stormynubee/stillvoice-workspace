import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, sep } from 'node:path';
import { build } from 'esbuild';

const sapphireLicense = new URL('./discord-sapphire-license.txt', import.meta.url);
// The tagged upstream versions include this notice, but these npm tarballs omit it.
const sapphirePackages = new Set(['@sapphire/async-queue@1.5.5', '@sapphire/snowflake@3.5.5']);

async function thirdPartyNotices(project, inputs) {
  const packages = new Set();
  for (const input of inputs) {
    const parts = input.split('/');
    const modules = parts.lastIndexOf('node_modules');
    if (modules < 0) continue;
    const scoped = parts[modules + 1].startsWith('@');
    packages.add(parts.slice(0, modules + (scoped ? 3 : 2)).join(sep));
  }
  const notices = await Promise.all([...packages].sort().map(async path => {
    const folder = join(project, path);
    const { name, version, license } = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
    const entries = await readdir(folder, { withFileTypes: true });
    const files = entries.filter(entry => entry.isFile() && /^(LICENSE|LICENCE|NOTICE|COPYING)(?:[.-].+)?$/i.test(entry.name));
    const texts = await Promise.all(files.map(file => readFile(join(folder, file.name), 'utf8')));
    const identifier = `${name}@${version}`;
    if (texts.length === 0 && sapphirePackages.has(identifier)) texts.push(await readFile(sapphireLicense, 'utf8'));
    return [`${identifier} (${license})`, ...texts].join('\n\n');
  }));
  return 'Discord runtime third-party licenses and notices\n\n' + [...new Set(notices)].join('\n\n---\n\n') + '\n';
}

export async function stageDiscordRuntime(project, destination) {
  const require = createRequire(join(project, 'package.json'));
  const { outputFiles, metafile } = await build({
    absWorkingDir: project,
    entryPoints: [require.resolve('discord.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    // The DM client works without these optional native accelerators.
    external: ['zlib-sync', 'bufferutil', 'utf-8-validate'],
    legalComments: 'eof',
    metafile: true,
    write: false,
  });
  const notices = await thirdPartyNotices(project, Object.keys(metafile.inputs));
  await mkdir(destination, { recursive: true });
  await Promise.all([
    writeFile(join(destination, 'client.cjs'), outputFiles[0].contents),
    writeFile(join(destination, 'THIRD-PARTY-NOTICES.txt'), notices),
  ]);
}
