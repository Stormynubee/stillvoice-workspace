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

async function workspace(width, height, reducedMotion = 'no-preference', clock = false) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, permissions: ['microphone'] });
  await context.addInitScript(() => {
    const state = {
      form: null, species: null, youngerSelf: null, name: '', palette: 'dusk',
      quiet: false, muted: false, off: false, growth: [], memories: [],
    };
    let locked = false;
    let seq = 0;
    let brain = { provider: 'off', model: 'fake-model', keySaved: false, cloudOff: false, monthlyCap: 300, used: 0, maxWords: 80, baseUrl: 'https://api.openai.com/v1', local: false, localLabel: 'Runs on this PC — nothing leaves the computer.' };
    let lastPayload = null;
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
        if (kind === 'brainStatus') return Promise.resolve({ ok: true, ...brain });
        if (kind === 'brainQuestion' || kind === 'brainSkip' || kind === 'brainCancel') return Promise.resolve({ ok: true, question: null });
        if (kind === 'brainSave') {
          brain = { ...brain, ...value, provider: value.provider || brain.provider, keySaved: value.key ? true : brain.keySaved };
          delete brain.key;
          return Promise.resolve({ ok: true, ...brain });
        }
        if (kind === 'brainAsk') {
          if (String(value?.message || '').toLowerCase().includes('want to die')) {
            return Promise.resolve({ ok: true, code: 'safety', tag: 'person', card: {
              title: "I'm really glad you told me.", body: 'You deserve support from a person right now.',
              adult: 'Talk to a trusted adult', note: 'This is not a crisis service and it is not monitored.',
              helplines: [{ name: 'Tele-MANAS', numbers: ['14416', '1-800 891 4416'] }, { name: 'Emergency', numbers: ['112'] }],
            } });
          }
          if (brain.provider === 'off' || brain.cloudOff) return Promise.resolve({ ok: true, tag: 'person', text: 'I heard you. That can be enough for now.' });
          lastPayload = { app: value.appName || '', message: value.message, memories: [], companion: { name: state.name } };
          return Promise.resolve({ ok: true, tag: 'ai', text: 'You said today felt heavy.', proposal: 'you like quiet mornings' });
        }
        if (kind === 'brainSeen') return Promise.resolve({ ok: true, payload: lastPayload });
        if (kind === 'grownupSet') { state.grownup = value?.passphrase; return Promise.resolve({ ok: Boolean(value?.passphrase) }); }
        if (kind === 'grownupCheck') return Promise.resolve({ ok: state.grownup != null && value?.passphrase === state.grownup });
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
  if (clock) await page.clock.install();
  await page.goto(origin + '/', { waitUntil: 'commit' });
  if (clock) await page.clock.resume();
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

  const brainPage = await workspace(1280, 800, 'reduce');
  await finishBoot(brainPage);
  const brainCard = brainPage.locator('.companion-card');
  await button(brainCard, 'Pet').focus();
  await brainPage.keyboard.press('Enter');
  await brainPage.waitForFunction(() => document.activeElement?.textContent?.includes('Lamp-moth'));
  await brainPage.keyboard.press('Enter');
  await brainPage.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Glow');
  await brainPage.keyboard.press('Enter');
  await brainPage.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Done');
  await brainPage.keyboard.press('Enter');
  const glow = button(brainPage, 'Glow');
  await glow.waitFor();
  await glow.focus();
  await brainPage.keyboard.press('Enter');
  await button(brainPage, 'Settings').focus();
  await brainPage.keyboard.press('Enter');
  const brainSettings = brainPage.getByRole('region', { name: 'Settings window', exact: true });
  await brainSettings.getByLabel('Provider').selectOption('openai');
  await brainSettings.getByLabel('Key').fill('not-a-real-key');
  await button(brainSettings, 'Save brain').focus();
  await brainPage.keyboard.press('Enter');
  await brainSettings.getByText('Key saved', { exact: true }).waitFor();
  await brainSettings.locator('.companion-brain').screenshot({ path: shots + '/brain-settings.png' });
  await button(taskbar(brainPage), 'Start').click();
  await brainPage.keyboard.press('Escape');
  await glow.focus();
  await brainPage.keyboard.press('Enter');
  await button(brainPage, 'Ask me a question').focus();
  await brainPage.keyboard.press('Enter');
  const answer = brainPage.getByLabel('Your answer');
  await answer.focus();
  await brainPage.keyboard.type('today felt heavy');
  await brainPage.keyboard.press('Enter');
  await brainPage.getByText('AI reply', { exact: true }).waitFor();
  await brainPage.locator('.companion-question').screenshot({ path: shots + '/question.png' });
  await button(brainPage, "No, don't keep it").focus();
  await brainPage.keyboard.press('Enter');
  assert.equal(await brainPage.getByText('you like quiet mornings', { exact: false }).count(), 0);
  await button(brainPage, 'What the AI sees').focus();
  await brainPage.keyboard.press('Enter');
  await brainPage.locator('.companion-seen').getByText(/today felt heavy/).waitFor();
  assert.equal(await brainPage.locator('.companion-seen').innerText().then(text => text.includes('not-a-real-key')), false);
  await brainPage.getByRole('group', { name: 'Companion', exact: true }).getByRole('button', { name: 'Settings', exact: true }).focus();
  await brainPage.keyboard.press('Enter');
  await brainSettings.getByLabel('Provider').selectOption('off');
  await button(brainSettings, 'Save brain').focus();
  await brainPage.keyboard.press('Enter');
  await glow.focus();
  await brainPage.keyboard.press('Enter');
  await button(brainPage, 'Ask me a question').focus();
  await brainPage.keyboard.press('Enter');
  await brainPage.getByLabel('Your answer').focus();
  await brainPage.keyboard.type('I want to die');
  await brainPage.keyboard.press('Enter');
  await brainPage.getByRole('region', { name: 'Support from a person', exact: true }).waitFor();
  await brainPage.getByText('14416', { exact: false }).waitFor();
  await brainPage.locator('.companion-safety').screenshot({ path: shots + '/safety-card.png' });
  assert.deepEqual(errors, []);
  await brainPage.context().close();
  console.log('PASS brain question, declined memory, redacted view, and safety card');

  const stuck = await workspace(1280, 800, 'no-preference', true);
  stuck.setDefaultTimeout(20000);
  await finishBoot(stuck);
  await button(stuck.locator('.companion-card'), 'Not now').click();
  await stuck.locator('.companion-card').waitFor({ state: 'detached' });
  await launchApp(stuck, 'Settings');
  const stuckSettings = stuck.getByRole('region', { name: 'Settings window', exact: true });
  await stuckSettings.getByLabel('Notice when I might be stuck').click();
  const consent = stuck.locator('.stuck-consent');
  await consent.waitFor();
  await consent.screenshot({ path: shots + '/stuck-consent.png' });
  await button(consent, 'Turn noticing on').click();
  const draftWindow = await launchApp(stuck, 'Write');
  const draft = draftWindow.getByRole('textbox', { name: 'Draft', exact: true });
  await draft.click();
  await stuck.keyboard.type('a');
  await stuck.clock.fastForward(95_000);
  const hand = stuck.getByRole('button', { name: 'A hand is here' });
  await hand.waitFor();
  await hand.screenshot({ path: shots + '/stuck-glow.png' });
  await hand.click();
  const ladder = stuck.getByRole('dialog', { name: 'Want a hand?' });
  await ladder.waitFor();
  await ladder.screenshot({ path: shots + '/stuck-ladder-write.png' });
  await button(ladder, 'Make this smaller').click();
  await ladder.getByText('Three small steps were added.').waitFor();
  await button(ladder, 'Why did you show up?').click();
  await ladder.getByText('You paused for a while after writing.').waitFor();
  await button(ladder, 'Not now').click();
  await stuck.getByText('Waiting longer before this notice today.').waitFor();
  await stuck.keyboard.press('Control+Shift+H');
  await ladder.waitFor();
  await ladder.screenshot({ path: shots + '/stuck-ladder-self.png' });
  await button(ladder, 'Make dwell slower').click();
  await ladder.getByText(/Dwell is now/).waitFor();
  await button(ladder, 'Undo').click();
  await ladder.getByText('Undone.').waitFor();
  await button(ladder, 'Close').click();
  async function ladderShot(name, expected, prepare) {
    await stuck.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('stillvoice.stuck.v1'));
      saved.lastOfferAt = 0;
      saved.notNowUntil = 0;
      saved.offersToday = 1;
      localStorage.setItem('stillvoice.stuck.v1', JSON.stringify(saved));
    });
    await stuck.reload({ waitUntil: 'commit' });
    await stuck.clock.resume();
    await finishBoot(stuck);
    const card = stuck.locator('.companion-card');
    if (await card.count()) {
      await button(card, 'Not now').click();
      await card.waitFor({ state: 'detached' });
    }
    await prepare();
    await stuck.clock.fastForward(2_000);
    const next = stuck.getByRole('button', { name: 'A hand is here' });
    await next.waitFor();
    await next.click();
    const panel = stuck.getByRole('dialog', { name: 'Want a hand?' });
    await button(panel, expected).waitFor();
    await panel.screenshot({ path: shots + '/stuck-ladder-' + name + '.png' });
    await button(panel, 'Close').click();
  }
  await ladderShot('friction', 'Make dwell slower', async () => {
    await stuck.evaluate(() => {
      const stamp = Date.now();
      for (let index = 0; index < 4; index += 1) {
        dispatchEvent(new CustomEvent('stillvoice:stuck-event', { detail: { type: 'dwell-cancel', t: stamp - 20_000 + index * 1000, app: 'write' } }));
      }
    });
  });
  await ladderShot('bounce', 'Pick just one thing', async () => {
    await stuck.evaluate(() => {
      const stamp = Date.now();
      for (let index = 0; index < 6; index += 1) {
        dispatchEvent(new CustomEvent('stillvoice:stuck-event', { detail: { type: 'switch', t: stamp - 20_000 + index * 1000, app: 'study' } }));
      }
    });
  });
  await ladderShot('reader', 'Read this page aloud', async () => {
    await launchApp(stuck, 'Reader');
    await stuck.evaluate(() => {
      dispatchEvent(new CustomEvent('stillvoice:stuck-event', { detail: { type: 'reader', t: Date.now() - 400_000, app: 'reader', ref: '2' } }));
    });
  });
  await stuck.keyboard.press('Control+Shift+Q');
  const tooMuch = stuck.getByRole('dialog', { name: 'Too much' });
  await tooMuch.waitFor();
  await tooMuch.screenshot({ path: shots + '/too-much.png' });
  await stuck.locator('[data-low-stim="true"]').screenshot({ path: shots + '/low-stim.png' });
  await button(tooMuch, 'Skip').click();
  await button(tooMuch, 'A calm breath').click();
  await tooMuch.locator('.calm-caption', { hasText: 'Breathe in through your nose' }).waitFor();
  await tooMuch.screenshot({ path: shots + '/calm-pacer.png' });
  await button(tooMuch, 'Leave low-stim').click();
  await stuck.locator('[data-low-stim="false"]').waitFor();
  await stuck.locator('[data-too-much]').focus();
  await stuck.keyboard.press('Space');
  await tooMuch.waitFor();
  await button(tooMuch, 'Body feels tense').click();
  await button(tooMuch, 'Hand and body reset').click();
  await button(tooMuch, 'Skip').click();
  await button(tooMuch, 'Leave low-stim').click();
  const calmSettings = await launchApp(stuck, 'Settings');
  await calmSettings.getByLabel('Age band').selectOption('18-plus');
  await button(calmSettings, 'Energise').click();
  const safety = stuck.getByRole('dialog', { name: 'Energise breathing' });
  await safety.waitFor();
  await safety.screenshot({ path: shots + '/wim-hof-safety.png' });
  await safety.getByLabel('I am sitting or lying down').check();
  await safety.getByLabel('I am not in or near water').check();
  await button(safety, 'Begin').click();
  await stuck.keyboard.press('Escape');
  await safety.getByText('Breathe in your own time').waitFor();
  await button(safety, 'Back').click();
  await button(calmSettings, 'Energise').click();
  await safety.getByLabel('I am sitting or lying down').check();
  await safety.getByLabel('I am not in or near water').check();
  await button(safety, 'Begin').click();
  await stuck.evaluate(() => dispatchEvent(new Event('stillvoice:calm-stop')));
  await safety.getByText('Breathe in your own time').waitFor();
  assert.deepEqual(errors, []);
  await stuck.context().close();
  console.log('PASS stuck consent, glow, ladder, undo, not now, low-stim, and breathing stop');

  const quietMotion = await workspace(1280, 800, 'reduce');
  await finishBoot(quietMotion);
  await button(quietMotion.locator('.companion-card'), 'Not now').click();
  await quietMotion.keyboard.press('Control+Shift+Q');
  const quietToo = quietMotion.getByRole('dialog', { name: 'Too much' });
  await button(quietToo, 'Skip').click();
  await button(quietToo, 'A calm breath').click();
  await quietToo.locator('.calm-count').waitFor();
  assert.equal(await quietToo.locator('.calm-pacer').count(), 0);
  await quietMotion.context().close();
  console.log('PASS reduced-motion text pacer');

  const pcPage = await workspace(1280, 800);
  await finishBoot(pcPage);
  await button(pcPage.locator('.companion-card'), 'Not now').click();
  await button(pcPage, 'Help with my PC').click();
  const pc = pcPage.getByRole('dialog', { name: 'Help with my PC' });
  await button(pc, 'Volume down').click();
  await pc.getByText('Turn the volume down.').waitFor();
  await pc.locator('.pc-preview').screenshot({ path: shots + '/pc-preview.png' });
  await button(pc, 'No').click();
  await button(pc, 'Lock the PC').click();
  await pc.getByText(/Lock the PC in/).waitFor();
  await pc.locator('.pc-preview').screenshot({ path: shots + '/pc-countdown.png' });
  await button(pc, 'Cancel').click();
  await button(pc, 'Hands off').click();
  await pc.getByText('Hands off. PC actions are paused.').waitFor();
  await pc.screenshot({ path: shots + '/pc-hands-off.png' });
  await pcPage.context().close();
  console.log('PASS PC preview, countdown, and hands off');
} finally {
  await browser.close();
}
