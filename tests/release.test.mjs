import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { resolveSysBridge } from '../desktop/sysbridge.mjs';
import { speechResources } from '../desktop/speech.mjs';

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

test('the Windows release has a new output directory and keeps both native runtimes', () => {
  const { forgeRelease } = require('../scripts/forge-release.cjs');
  const config = forgeRelease(resolve('.'), 'win32', 'x64', {});
  const version = require('../package.json').version;
  assert.notEqual(version, '0.7.0');
  assert.equal(require('../package-lock.json').packages[''].version, version);
  assert.equal(resolve(config.outDir), resolve('out/v' + version));
  const resources = config.packagerConfig.extraResource.map(resource => resolve(resource));
  assert.ok(resources.includes(resolve('resources/whisper')));
  assert.ok(resources.includes(resolve('resources/sysbridge')));
});

test('portable makers use host-native resources and the Mac declares device usage', async () => {
  const { forgeRelease } = require('../scripts/forge-release.cjs');
  const root = resolve('.');
  const linux = forgeRelease(root, 'linux', 'x64', {});
  assert.deepEqual(linux.makers.map(maker => maker.name), ['@electron-forge/maker-deb', '@electron-forge/maker-rpm']);
  assert.match(linux.outDir, /linux-x64$/);
  assert.equal(linux.packagerConfig.executableName, 'stillvoice-workspace');
  assert.ok(linux.packagerConfig.extraResource.every(resource => !resource.endsWith('sysbridge')));
  const mac = forgeRelease(root, 'darwin', 'arm64', {});
  assert.deepEqual(mac.makers.map(maker => maker.name), ['@electron-forge/maker-dmg']);
  assert.ok(mac.packagerConfig.usageDescription.Camera && mac.packagerConfig.usageDescription.Microphone);
  assert.equal(mac.packagerConfig.osxNotarize, undefined);
  const release = forgeRelease(root, 'darwin', 'arm64', {
    STILLVOICE_MAC_SIGN_IDENTITY: 'Developer ID Application: Example',
    STILLVOICE_MAC_NOTARY_PROFILE: 'example-notary',
  });
  assert.deepEqual(release.packagerConfig.osxNotarize, { keychainProfile: 'example-notary' });
  assert.throws(() => forgeRelease(root, 'darwin', 'arm64', { STILLVOICE_MAC_NOTARY_PROFILE: 'alone' }), /both/i);
  await assert.rejects(linux.hooks.generateAssets({}, 'linux', 'arm64'), /same platform and architecture/i);
});

test('Forge retains the workspace registry imported by Electron main', () => {
  const ignores = require('../forge.config.cjs').packagerConfig.ignore;
  for (const entry of ['/src', '/src/core', '/src/core/workspace.mjs']) {
    assert.ok(ignores.every(rule => !rule.test(entry)), entry + ' must be packaged');
  }
  assert.ok(ignores.some(rule => rule.test('/src/App.jsx')));
});

test('native speech resources agree with the release layout and archived Windows paths', () => {
  const { portableWhisper } = require('../scripts/forge-release.cjs');
  const appPath = resolve('.');
  for (const [platform, arch] of [['linux', 'x64'], ['darwin', 'arm64']]) {
    assert.equal(speechResources({ appPath, platform, arch }), portableWhisper(appPath, platform, arch));
  }
  assert.equal(speechResources({ appPath, platform: 'win32' }), resolve('resources/whisper'));
  assert.equal(speechResources({ packaged: true, resourcesPath: resolve('bundle/resources') }), resolve('bundle/resources/whisper'));
});
