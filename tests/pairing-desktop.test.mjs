import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameAppOrigin, allowAppPermission } from '../desktop/policy.mjs';
import { squirrelShortcutOption } from '../desktop/windows-install.mjs';
import { desktopLanMode, lanRelaunchArgs } from '../desktop/lan-mode.mjs';

const origin = 'http://127.0.0.1:42913';

test('desktop privileges are limited to the main app frame and expected origins', () => {
  assert.equal(sameAppOrigin(origin + '/phone', origin), true);
  assert.equal(sameAppOrigin('http://127.0.0.1:42914/', origin), false);
  assert.equal(sameAppOrigin('file:///app/index.html', origin), false);
  assert.equal(sameAppOrigin('https://suspicious.example/' + origin, origin), false);
  assert.equal(allowAppPermission('media', origin, { isMainFrame: true, mediaTypes: ['video'] }, origin), true);
  assert.equal(allowAppPermission('media', origin, { isMainFrame: false, mediaTypes: ['video'] }, origin), false);
  assert.equal(allowAppPermission('display-capture', origin, { isMainFrame: true }, origin), false);
  assert.equal(allowAppPermission('fullscreen', origin, { isMainFrame: true }, origin), true);
  assert.equal(allowAppPermission('media', 'https://remote.example', { isMainFrame: true }, origin), false);
});

test('Windows installer lifecycle arguments create or remove shortcuts while first run launches normally', () => {
  assert.equal(squirrelShortcutOption(['--squirrel-install', '0.1.0']), '--createShortcut');
  assert.equal(squirrelShortcutOption(['--squirrel-updated', '0.2.0']), '--createShortcut');
  assert.equal(squirrelShortcutOption(['--squirrel-uninstall', '0.2.0']), '--removeShortcut');
  assert.equal(squirrelShortcutOption(['--squirrel-obsolete', '0.1.0']), '');
  assert.equal(squirrelShortcutOption(['--squirrel-firstrun']), null);
  assert.equal(squirrelShortcutOption(['--lan', '--fullscreen']), null);
});

test('Windows LAN is off by default and a local-only relaunch overrides the inherited LAN flag', () => {
  assert.equal(desktopLanMode([], undefined), false);
  assert.equal(desktopLanMode(['--lan'], undefined), true);
  assert.equal(desktopLanMode([], '1'), true);
  assert.equal(desktopLanMode(['--no-lan'], '1'), false);
  assert.equal(desktopLanMode(['--lan', '--no-lan'], '1'), false);
});

test('LAN relaunch arguments keep the development app entry and packaged options', () => {
  const development = ['C:/Electron/electron.exe', '.', '--fullscreen', '--no-lan'];
  const packaged = ['C:/Apps/StillVoiceWorkspace.exe', '--fullscreen', '--lan', '--custom=value'];
  assert.deepEqual(lanRelaunchArgs(development, true), ['.', '--fullscreen', '--lan']);
  assert.deepEqual(lanRelaunchArgs(packaged, false), ['--fullscreen', '--custom=value', '--no-lan']);
  assert.deepEqual(lanRelaunchArgs(['C:/Apps/StillVoiceWorkspace.exe'], true), ['--lan']);
});
