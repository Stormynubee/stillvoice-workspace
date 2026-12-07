import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);

test('the development Discord client uses only DM intents and handles uncached channels', async () => {
  const { createDiscordClient } = await import('../desktop/study-discord-client.mjs');
  const { Client, GatewayIntentBits, Partials, version } = require('discord.js');
  const client = await createDiscordClient();
  try {
    assert.equal(version, '14.28.1');
    assert.ok(client instanceof Client);
    assert.equal(client.options.intents.bitfield, GatewayIntentBits.DirectMessages);
    assert.deepEqual(client.options.partials, [Partials.Channel]);
  } finally {
    await client.destroy();
  }
});

test('Forge registers the standalone Discord runtime for every release target', () => {
  const { forgeRelease } = require('../scripts/forge-release.cjs');
  for (const [platform, arch] of [['win32', 'x64'], ['linux', 'x64'], ['darwin', 'arm64']]) {
    const config = forgeRelease(root, platform, arch, {}).packagerConfig;
    assert.ok(config.extraResource.some(path => basename(path) === 'study-discord'));
    assert.ok(config.ignore.some(rule => rule.test('/node_modules/discord.js')));
    assert.ok(config.ignore.every(rule => !rule.test('/desktop/study-discord-client.mjs')));
  }
});

test('the staged Discord client loads without application or optional dependencies installed', async () => {
  const { stageDiscordRuntime } = await import('../scripts/stage-discord-runtime.mjs');
  const installation = await mkdtemp(join(tmpdir(), 'stillvoice-discord-'));
  try {
    const resources = join(installation, 'resources');
    const app = join(resources, 'app.asar', 'desktop');
    const staged = join(resources, 'study-discord');
    await stageDiscordRuntime(root, staged);
    const licenses = await readFile(join(staged, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
    assert.match(licenses, /discord\.js@14\.28\.1/);
    assert.match(licenses, /Apache License/);
    assert.match(licenses, /@sapphire\/snowflake@3\.5\.5 \(MIT\)\s+# The MIT License \(MIT\)\s+Copyright/);
    await mkdir(app, { recursive: true });
    const module = join(app, 'study-discord-client.mjs');
    await copyFile(join(root, 'desktop', basename(module)), module);

    await run(process.execPath, ['--input-type=module', '--eval', `
      import assert from 'node:assert/strict';
      import { createRequire } from 'node:module';
      import { join } from 'node:path';
      process.resourcesPath = process.cwd();
      const { createDiscordClient } = await import(${JSON.stringify('./' + relative(resources, module).replaceAll('\\', '/'))});
      const require = createRequire(import.meta.url);
      assert.throws(() => require.resolve('discord.js'), { code: 'MODULE_NOT_FOUND' });
      const { Client, GatewayIntentBits, Partials, version } = require(join(process.resourcesPath, 'study-discord', 'client.cjs'));
      const client = await createDiscordClient();
      try {
        assert.equal(version, '14.28.1');
        assert.ok(client instanceof Client);
        assert.equal(client.options.intents.bitfield, GatewayIntentBits.DirectMessages);
        assert.deepEqual(client.options.partials, [Partials.Channel]);
      } finally {
        await client.destroy();
      }
    `], { cwd: dirname(staged), env: { ...process.env, NODE_PATH: '' }, timeout: 15_000 });
  } finally {
    await rm(installation, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
});
