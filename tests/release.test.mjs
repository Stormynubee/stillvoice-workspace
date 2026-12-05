import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { resolveSysBridge } from '../desktop/sysbridge.mjs';

const require = createRequire(import.meta.url);

test('packaged SysBridge resolves outside app.asar and ignores developer overrides', () => {
  assert.equal(resolveSysBridge({
    packaged: true, resourcesPath: 'Release/resources', appPath: 'Release/resources/app.asar',
    devOverride: 'D:/old/SysBridge.exe',
  }), resolve('Release/resources/sysbridge/SysBridge.exe'));
});

test('unpacked SysBridge uses staged resources or an explicit development override', () => {
  assert.equal(resolveSysBridge({ packaged: false, appPath: 'checkout' }),
    resolve('checkout/resources/sysbridge/SysBridge.exe'));
  assert.equal(resolveSysBridge({ packaged: false, appPath: 'checkout', devOverride: 'fixtures/SysBridge.exe' }),
    resolve('fixtures/SysBridge.exe'));
});

test('v0.7.0 release has an isolated output directory and copies both native runtimes', () => {
  const config = require('../forge.config.cjs');
  assert.equal(require('../package.json').version, '0.7.0');
  assert.equal(require('../package-lock.json').packages[''].version, '0.7.0');
  assert.equal(resolve(config.outDir), resolve('out/v0.7.0'));
  const resources = config.packagerConfig.extraResource.map(resource => resolve(resource));
  assert.ok(resources.includes(resolve('resources/whisper')));
  assert.ok(resources.includes(resolve('resources/sysbridge')));
});

test('Forge retains the workspace registry imported by Electron main', () => {
  const ignores = require('../forge.config.cjs').packagerConfig.ignore;
  for (const entry of ['/src', '/src/core', '/src/core/workspace.mjs']) {
    assert.ok(ignores.every(rule => !rule.test(entry)), entry + ' must be packaged');
  }
  assert.ok(ignores.some(rule => rule.test('/src/App.jsx')));
});
