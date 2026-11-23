import assert from 'node:assert/strict';
import test from 'node:test';
import { menuPosition, wakeShortcut, desktopPreferences, wallpapers } from '../src/core/desktop-preferences.mjs';

test('shutdown wakes with Control and the period key, including localized layouts', () => {
  assert.equal(wakeShortcut({ ctrlKey: true, key: '.' }), true);
  assert.equal(wakeShortcut({ ctrlKey: true, code: 'Period', key: 'ç' }), true);
  assert.equal(wakeShortcut({ ctrlKey: true, altKey: true, key: '.' }), false);
  assert.equal(wakeShortcut({ ctrlKey: true, repeat: true, key: '.' }), false);
  assert.equal(wakeShortcut({ key: '.' }), false);
});

test('context menus stay inside a narrow desktop even near the bottom edge', () => {
  assert.deepEqual(menuPosition(380, 740, 390, 760, 230, 216), { left: 152, top: 536 });
  assert.deepEqual(menuPosition(0, 0, 1240, 880, 230, 216), { left: 8, top: 8 });
});

test('personalization loads safe defaults and preserves known options', () => {
  const defaults = desktopPreferences({ wallpaper: 'https://example.invalid/', accent: 'some-css', wallpaperPosition: 'tile' });
  assert.equal(defaults.wallpaper, 'lake');
  assert.equal(defaults.accent, 'mood');
  assert.equal(defaults.wallpaperPosition, 'fill');
  const custom = desktopPreferences({ wallpaper: 'custom', accent: 'ocean', wallpaperPosition: 'fit', clockVisible: false, compactBar: true });
  assert.equal(custom.wallpaper, 'custom');
  assert.equal(custom.accent, 'ocean');
  assert.equal(custom.wallpaperPosition, 'fit');
  assert.equal(custom.clockVisible, false);
  assert.equal(custom.compactBar, true);
  assert.equal(new Set(wallpapers.map(item => item.id)).size, 9);
  assert.deepEqual(wallpapers.filter(item => item.generated).map(item => item.id), ['monsoon', 'chandipur', 'desert']);
});
