import assert from 'node:assert/strict';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const shots = fileURLToPath(new URL('../docs/companion/screenshots', import.meta.url));
const origin = 'https://stillvoice.workspace.test';
const contentTypes = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json',
};
const taskbar = page => page.getByRole('navigation', { name: 'Taskbar', exact: true });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const boot = page => page.locator('#startup');

async function routeBuild(route) {
  const { pathname } = new URL(route.request().url());
  const file = resolve(dist, pathname === '/' ? 'index.html' : '.' + decodeURIComponent(pathname));
  if (!file.startsWith(dist + sep)) return route.fulfill({ status: 404, body: 'Unknown path' });
  try {
    if (!(await stat(file)).isFile()) return route.fulfill({ status: 404, body: 'Unknown path' });
    return route.fulfill({ body: await readFile(file), contentType: contentTypes[extname(file)] || 'application/octet-stream' });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return route.fulfill({ status: 404, body: 'Unknown path' });
  }
}

async function finishBoot(page) {
  await button(boot(page), 'Skip check-in').click();
  await boot(page).waitFor({ state: 'detached' });
  await taskbar(page).waitFor();
}

const browserArgs = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const browser = await chromium.launch({ headless: true, channel: process.env.STILLVOICE_CHROME_CHANNEL || 'chrome', args: browserArgs }).catch(error => {
  if (process.env.STILLVOICE_CHROME_CHANNEL) throw error;
  return chromium.launch({ headless: true, args: browserArgs });
});
const errors = [];

async function workspace(width, height, reducedMotion = 'no-preference') {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, permissions: ['microphone'] });
  await context.addInitScript(() => {
    const state = {
      form: null, species: null, youngerSelf: null, name: '', palette: 'dusk',
      quiet: false, muted: false, off: false, growth: [], memories: [],
    };
    let locked = false;
    let seq = 0;
    function status() {
      return {
        ok: true, needsChoice: state.form == null, form: state.form, species: state.species,
        youngerSelf: state.youngerSelf, name: state.name, palette: state.palette,
        off: state.off, quiet: state.quiet, muted: state.muted, asleep: false,
        memory: true, memoryMessage: '', growth: state.growth, memories: state.memories, pose: 'resting',
      };
    }
    function apply(input = {}) {
      if (input.form === 'later') { state.form = 'later'; return { ok: true, ...status() }; }
      if (input.form) state.form = input.form;
      if (input.species) state.species = input.species;
      if (input.youngerSelf) state.youngerSelf = input.youngerSelf;
      if (input.palette) state.palette = input.palette;
      if (typeof input.name === 'string' && input.name.trim()) state.name = input.name.trim();
      if (typeof input.quiet === 'boolean') state.quiet = input.quiet;
      if (typeof input.muted === 'boolean') state.muted = input.muted;
      if (typeof input.off === 'boolean') state.off = input.off;
      if (!state.name && state.form === 'younger-self') state.name = 'Little me';
      if (!state.name && state.form === 'pet') state.name = 'Glow';
      return { ok: true, ...status() };
    }
    globalThis.stillvoiceDesktop = {
      companion(kind, value) {
        if (kind === 'status') return Promise.resolve(status());
        if (kind === 'choose' || kind === 'update') return Promise.resolve(apply(value));
        if (kind === 'remember') {
          state.memories = [...state.memories, { id: 'm' + (++seq), text: value.text, source: 'said', createdAt: Date.now() }];
          return Promise.resolve({ ok: true, ...status() });
        }
        if (kind === 'delete') {
          state.memories = state.memories.filter(item => item.id !== value.id);
          return Promise.resolve({ ok: true, ...status() });
        }
        if (kind === 'forget') { state.memories = []; return Promise.resolve({ ok: true, ...status() }); }
        if (kind === 'greet') return Promise.resolve({ ok: true, speak: true, line: 'greet', form: state.form, growth: state.growth, pose: 'listening', ...status() });
        if (kind === 'goodnight') return Promise.resolve({ ok: true, speak: true, line: 'goodnight', form: state.form, pose: 'sleeping', ...status() });
        if (kind === 'moment') return Promise.resolve({ ok: true, speak: false, growth: state.growth, ...status() });
        if (kind === 'export') return Promise.resolve(status());
        return Promise.resolve({ ok: false });
      },
      privateCheckInAvailable: () => Promise.resolve(true),
      focusLock(enabled) {
        if (typeof enabled === 'boolean') locked = enabled;
        return Promise.resolve(locked);
      },
    };
  });
  await context.route(origin + '/**', routeBuild);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/', { waitUntil: 'commit' });
  return page;
}

async function launchApp(page, name) {
  await button(taskbar(page), 'Start').click();
  const menu = page.getByRole('region', { name: 'Start menu', exact: true });
  await button(menu, 'All apps').click();
  await button(menu, name).click();
  const window = page.getByRole('region', { name: name + ' window', exact: true });
  await window.waitFor();
  return window;
}

await mkdir(shots, { recursive: true });

try {
  const keyboard = await workspace(1280, 800, 'reduce');
  await finishBoot(keyboard);
  const card = keyboard.locator('.companion-card');
  await card.waitFor();
  await card.screenshot({ path: shots + '/picker.png' });
  await card.focus();
  await keyboard.keyboard.press('Tab');
  await keyboard.keyboard.press('Enter');
  await keyboard.waitForFunction(() => document.activeElement?.textContent?.includes('Lamp-moth'));
  await keyboard.keyboard.press('Enter');
  await keyboard.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Glow');
  await keyboard.keyboard.press('Enter');
  await keyboard.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Done');
  await keyboard.keyboard.press('Enter');
  const dock = button(keyboard, 'Glow');
  await dock.waitFor();
  assert.equal(await keyboard.locator('.companion-figure').evaluate(node => node.getAnimations({ subtree: true }).length), 0);
  await keyboard.locator('.companion-dock').screenshot({ path: shots + '/dock.png' });
  await dock.click();
  await button(keyboard, 'Memory jar').click();
  await button(keyboard, 'quiet mornings').click();
  await keyboard.getByText('Remember that I like quiet mornings.', { exact: true }).waitFor();
  await keyboard.locator('.companion-jar').screenshot({ path: shots + '/memory-jar.png' });
  await button(keyboard, 'Delete this memory').click();
  await keyboard.getByText('Remember that I like quiet mornings.', { exact: true }).waitFor({ state: 'detached' });
  await button(keyboard, 'Back').click();
  await button(keyboard, 'Settings').click();
  const settings = keyboard.getByRole('region', { name: 'Settings window', exact: true });
  await button(settings, 'Change companion').click();
  await button(settings, 'Pet').click();
  await button(settings, 'Lamp-moth').click();
  await settings.getByLabel('Your name').fill('Misty');
  await button(settings, 'Use typed name').click();
  await button(settings, 'Done').click();
  await button(keyboard, 'Misty').waitFor();
  await keyboard.keyboard.press('Control+Backslash');
  await keyboard.locator('.focus-ribbon').waitFor();
  assert.equal(await keyboard.locator('.companion-dock, .companion-card').count(), 0);
  await keyboard.keyboard.press('Escape');
  await keyboard.locator('.companion-dock').waitFor();
  await button(taskbar(keyboard), 'Write').click();
  const write = keyboard.getByRole('region', { name: 'Write window', exact: true });
  await button(write, 'Check in now').click();
  await write.getByRole('region', { name: 'Private check-in', exact: true }).waitFor();
  assert.equal(await keyboard.locator('.companion-dock, .companion-card').count(), 0);
  await button(write, 'Close check-in').click();
  await keyboard.locator('.companion-dock').waitFor();
  await launchApp(keyboard, 'Affect Check');
  assert.equal(await keyboard.locator('.companion-dock, .companion-card').count(), 0);
  assert.deepEqual(errors, []);
  await keyboard.context().close();
  console.log('PASS keyboard, reduced motion, memory jar, settings, Focus Lock, private check-in, and Affect Check');

  const younger = await workspace(1100, 760);
  await finishBoot(younger);
  const youngCard = younger.locator('.companion-card');
  await youngCard.focus();
  await younger.keyboard.press('Tab');
  await younger.keyboard.press('Tab');
  await younger.keyboard.press('Enter');
  await younger.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Next');
  await younger.keyboard.press('Enter');
  await younger.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Little me');
  await younger.keyboard.press('Enter');
  await button(younger, 'Little me').waitFor();
  assert.equal(await younger.locator('video').count(), 0);
  await younger.context().close();
  console.log('PASS younger self without a camera');

  const later = await workspace(1100, 760);
  await finishBoot(later);
  const laterCard = later.locator('.companion-card');
  await button(laterCard, 'Not now').focus();
  await later.keyboard.press('Enter');
  await laterCard.waitFor({ state: 'detached' });
  await taskbar(later).waitFor();
  assert.equal(await later.locator('.companion-dock').count(), 0);
  await later.context().close();
  console.log('PASS Not now leaves the workspace without a dock');
} finally {
  await browser.close();
}
