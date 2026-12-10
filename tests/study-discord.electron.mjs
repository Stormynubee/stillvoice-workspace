import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';

// From the repository root: npm run build; node tests/study-discord.electron.mjs
assert.equal(process.platform, 'win32', 'This acceptance test uses Windows Electron and its secure storage.');
const root = fileURLToPath(new URL('../', import.meta.url));
const bootstrap = fileURLToPath(new URL('./fixtures/study-discord-bootstrap.mjs', import.meta.url));
await access(join(root, 'dist', 'index.html')).catch(cause => {
  throw new Error('Build the renderer with npm run build before running this acceptance test.', { cause });
});

async function localPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return String(port);
}

const profile = await mkdtemp(join(tmpdir(), 'stillvoice-discord-'));
const timeout = 15_000;
let electron;
try {
  const roaming = join(profile, 'AppData', 'Roaming');
  const local = join(profile, 'AppData', 'Local');
  await Promise.all([mkdir(roaming, { recursive: true }), mkdir(local, { recursive: true })]);
  electron = await _electron.launch({
    cwd: root,
    args: [bootstrap, '--mode=dev', '--user-data-dir=' + profile],
    timeout: 25_000,
    env: { ...process.env, APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: profile,
      STILLVOICE_LAN: '0', STILLVOICE_PORT: await localPort() },
  });
  const pc = await electron.firstWindow();
  pc.setDefaultTimeout(timeout);
  const errors = [];
  pc.on('pageerror', error => errors.push(error.message));

  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const windowFor = name => pc.getByRole('region', { name: `${name} window`, exact: true });
  const taskbar = pc.getByRole('navigation', { name: 'Taskbar' });
  const menu = pc.getByRole('region', { name: 'Start menu' });
  const connect = windowFor('Connect');
  const preview = connect.getByRole('region', { name: 'Study Bridge preview', exact: true });
  const discord = connect.locator('details').filter({ has: pc.locator('summary').filter({ hasText: /^Discord\b/ }) });
  const mode = discord.getByRole('combobox', { name: 'Discord execution mode', exact: true });
  const status = text => discord.getByRole('status').filter({ hasText: text });
  async function launch(name) {
    await button(taskbar, 'Start').click();
    await button(menu, 'All apps').click();
    await button(menu, name).click();
    await windowFor(name).waitFor();
  }
  async function openDiscord() {
    if (!await discord.evaluate(details => details.open)) await discord.locator('summary').click();
  }
  const read = () => pc.evaluate(() => JSON.parse(localStorage.getItem('stillvoice.workspace.v1')));
  const work = async () => {
    const { drafts, tasks, focus } = await read();
    return { drafts, tasks, focus };
  };
  const readRequests = () => pc.evaluate(() => globalThis.discordAcceptanceRequests);
  const outbox = () => electron.evaluate(() => globalThis.studyDiscordTest.outbox);
  const voiceEvents = () => electron.evaluate(() => globalThis.studyDiscordTest.voiceEvents);
  const deliver = (content, options = {}) => electron.evaluate(async (_, data) => {
    const id = globalThis.studyDiscordTest.deliver(data);
    await new Promise(resolve => setImmediate(resolve));
    return id;
  }, { content, ...options });
  async function waitForReply(expected, after) {
    const deadline = Date.now() + timeout;
    let messages;
    do {
      messages = (await outbox()).slice(after);
      const match = messages.find(({ content }) => typeof expected === 'string'
        ? content.startsWith(expected) : expected.test(content));
      if (match) return match;
      await delay(50);
    } while (Date.now() < deadline);
    throw new Error(`Missing Discord response ${String(expected)}; got ${JSON.stringify(messages)}`);
  }
  async function dm(content, expected, options = {}) {
    const after = (await outbox()).length;
    const id = await deliver(content, options);
    return { id, response: await waitForReply(expected, after) };
  }
  async function assertMode(expected) {
    await mode.and(discord.locator('select:enabled')).waitFor();
    assert.equal(await mode.inputValue(), expected);
    await dm('!mOdE', new RegExp(`^Mode:\\s*${expected}\\b`, 'i'));
  }
  async function pair(code) {
    await button(discord, 'Create Discord invitation').click();
    const invite = status('Send !pair').locator('code');
    await invite.waitFor();
    const invitation = await invite.textContent();
    assert.match(invitation, /^!pair [\w-]{16}$/);
    return dm(invitation.replace(/^!pair\b/, code), 'Pairing requested.');
  }
  async function assertDenied(label, messages, state) {
    const count = (await outbox()).length;
    const requests = await readRequests();
    for (const [content, options] of messages) await deliver(content, options);
    // Denials deliberately have no response; let the main-process event queue
    // and renderer IPC settle before checking that nothing crossed the boundary.
    await delay(250);
    assert.equal((await outbox()).length, count, `${label}: no Discord response`);
    assert.deepEqual(await readRequests(), requests, `${label}: no workspace request IPC`);
    assert.deepEqual(await work(), state, `${label}: no workspace writes`);
  }
  function assertCapture(before, after, { title, note, course }) {
    const drafts = after.drafts.filter(draft => !before.drafts.some(item => item.id === draft.id));
    const tasks = after.tasks.filter(task => !before.tasks.some(item => item.id === task.id));
    assert.equal(after.drafts.length, before.drafts.length + 1);
    assert.equal(after.tasks.length, before.tasks.length + 1);
    assert.equal(drafts.length, 1);
    assert.equal(tasks.length, 1);
    assert.equal(drafts[0].title, title);
    assert.equal(drafts[0].body, note);
    assert.equal(tasks[0].title, title);
    assert.equal(tasks[0].course, course);
    assert.equal(tasks[0].draftId, drafts[0].id);
    assert.deepEqual(after.focus, before.focus, 'The running timer (including its original deadline) must not change');
  }

  await button(pc, 'Skip check-in').click();
  await pc.evaluate(() => {
    // Passive observer on the production preload subscription, with no writes
    // to the bridge, the real app state, or its IPC responses.
    globalThis.discordAcceptanceRequests = [];
    globalThis.stillvoiceDesktop.onStudyRequest(({ request }) => {
      globalThis.discordAcceptanceRequests.push(request.type);
    });
  });
  await launch('Focus');
  const focus = windowFor('Focus');
  await button(focus, 'Timer').click();
  await button(focus, 'Edit durations').click();
  await focus.getByLabel('Timer minutes', { exact: true }).fill('27');
  await button(focus, 'Save durations').click();
  await button(focus, 'Start').click();
  await focus.getByRole('status').filter({ hasText: /^Running$/ }).waitFor();
  const before = await work();
  assert.equal(before.focus.status, 'running');
  assert.equal(before.focus.durationMs, 27 * 60_000);

  await launch('Connect');
  await openDiscord();
  await status('Bot: Stopped.').waitFor();
  const token = discord.getByLabel('Discord bot token', { exact: true });
  await token.fill('AcceptanceFakeToken000000.notreal.localfixture000000000000');
  await button(discord, 'Save Discord token').click();
  await status('Bot: Connected · stillvoice_test_bot').waitFor();
  await status('Discord token saved.').waitFor();
  assert.equal(await status(/will connect now/i).count(), 0, 'Token feedback must not imply the connected bot is still starting');
  assert.equal(await token.inputValue(), '', 'The saved bot token must not remain in the UI');
  await status('No Discord account approved.').waitFor();

  await button(discord, 'Stop Discord bot').click();
  await status('Bot: Stopped.').waitFor();
  await button(discord, 'Start Discord bot').click();
  await status('Bot: Connected · stillvoice_test_bot').waitFor();
  await pc.waitForFunction(() => [...document.querySelectorAll('button')]
    .some(element => element.textContent === 'Create Discord invitation' && !element.disabled));
  assert.equal(await status(/starting the Discord bot/i).count(), 0, 'Restart feedback must not outlive the connection state');

  const title = 'Compare Water Loss with NASA Sensors in shade and sunlight';
  const note = `${title}.`;
  const course = 'SciEnce Lab';
  const request = `SaVe ThIs As A ${course} NoTe: ${note} MaKe It A TaSk and start a ten-minute Focus session.`;
  await assertDenied('Before requesting approval', [[request]], before);
  const pairing = await pair('!PaIr');
  await status('Discord account study_acceptance (ID: 550000000000000002) requested access.').waitFor();
  await assertDenied('While PC approval is pending', [[request], ['!confirm', { replyTo: pairing.response.id }]], before);
  await button(discord, 'Approve Discord account').click();
  await status('Approved account: study_acceptance.').waitFor();
  await assertMode('review');
  assert.deepEqual(await work(), before);
  console.log('PASS Windows PC token setup and explicit Discord account approval; unapproved DMs never reach the workspace');

  const proposal = await dm(request, 'Study Bridge preview: Save a note in Write');
  assert.match(proposal.response.content, /Reply to this message with `!confirm`/);
  await preview.getByText(`${title} · ${course}`, { exact: true }).waitFor();
  assert.deepEqual(await readRequests(), ['propose']);
  assert.deepEqual(await work(), before, 'Previewing must not write a draft, task, or timer change');
  const confirmation = await dm('!cOnFiRm', 'Note and linked Study task saved. The focus timer was not changed.',
    { replyTo: proposal.response.id });
  const draftField = windowFor('Write').getByRole('textbox', { name: 'Draft', exact: true });
  assert.equal(await draftField.inputValue(), note);
  const captured = await work();
  assertCapture(before, captured, { title, note, course });
  assert.deepEqual(await readRequests(), ['propose', 'confirm']);
  await assertDenied('Replayed Discord confirmation', [['!confirm', { id: confirmation.id, replyTo: proposal.response.id }]], captured);
  await dm('!confirm', 'Reply to the current Study Bridge preview or receipt', { replyTo: proposal.response.id });
  assert.deepEqual(await work(), captured, 'A fresh reply to the already confirmed message cannot create duplicates');
  console.log('PASS default Review accepts mixed-case commands, preserves note and course casing, and never resets running Focus');

  await launch('Connect');
  await openDiscord();
  const old = await dm('Save a Science note: Revise the lab checklist. Make it a task.', 'Study Bridge preview:');
  await preview.getByText('Revise the lab checklist · Science', { exact: true }).waitFor();
  await button(preview, 'Edit preview').click();
  const revised = { title: 'Review the revised lab checklist', note: 'Bring a ruler and record the units.', course: 'Science' };
  await preview.getByLabel('Note title', { exact: true }).fill(revised.title);
  await preview.getByRole('textbox', { name: 'Note', exact: true }).fill(revised.note);
  const replyCount = (await outbox()).length;
  await button(preview, 'Update preview').click();
  await preview.getByText(`${revised.title} · Science`, { exact: true }).waitFor();
  await waitForReply('The PC updated the preview.', replyCount);
  const afterEditRequests = await readRequests();
  await dm('!confirm', 'Reply to the current Study Bridge preview or receipt', { replyTo: old.response.id });
  assert.deepEqual(await readRequests(), afterEditRequests, 'The old DM reply must be rejected before requesting renderer confirmation');
  assert.deepEqual(await work(), captured, 'An edited preview still needs PC approval');
  await button(preview, 'Confirm Study action').click();
  assert.equal(await draftField.inputValue(), revised.note);
  const afterEdit = await work();
  assertCapture(captured, afterEdit, revised);
  console.log('PASS editing the preview on the PC invalidates the old DM reply and only the revised PC preview can save');

  await launch('Connect');
  await openDiscord();
  const beforeSwitch = await dm('Save a Science note: Discard this preview when the mode changes.', 'Study Bridge preview:');
  await preview.waitFor();
  await mode.selectOption('instant');
  await preview.waitFor({ state: 'hidden' });
  await assertMode('instant');
  await dm('!cOnFiRm', 'Reply to the current Study Bridge preview or receipt', { replyTo: beforeSwitch.response.id });
  assert.deepEqual(await work(), afterEdit, 'Switching modes dismisses the pending preview without applying it');

  const taskTitle = 'Review Chapter 3: NaCl';
  const taskCourse = 'STEM Lab';
  const taskRequest = `CrEaTe A ${taskCourse} TaSk: ${taskTitle}`;
  const instant = await dm(taskRequest, 'Study task saved.');
  assert.match(instant.response.content, /!undo/i);
  await windowFor('Study').waitFor();
  const afterInstant = await work();
  assert.deepEqual(afterInstant.drafts, afterEdit.drafts, 'A standalone task never creates a blank draft');
  assert.deepEqual(afterInstant.focus, afterEdit.focus, 'A standalone task does not reset Focus');
  assert.equal(afterInstant.tasks.length, afterEdit.tasks.length + 1);
  const [task] = afterInstant.tasks.filter(item => !afterEdit.tasks.some(oldTask => oldTask.id === item.id));
  assert.deepEqual({ title: task.title, course: task.course, draftId: task.draftId },
    { title: taskTitle, course: taskCourse, draftId: null });
  assert.equal(await preview.count(), 0, 'Instant mode does not show a preview for an exact standalone task');
  await assertDenied('Replayed Instant task', [[taskRequest, { id: instant.id }]], afterInstant);
  await dm('!uNdO', /undone/i, { replyTo: instant.response.id });
  assert.deepEqual(await work(), afterEdit, 'Undo removes only the standalone task');

  await launch('Connect');
  await openDiscord();
  const forced = await dm('!ReViEw Save a Science note: This stays a preview.', 'Study Bridge preview:');
  await preview.getByText('This stays a preview · Science', { exact: true }).waitFor();
  assert.deepEqual(await work(), afterEdit, '!review must override Instant without writing');
  const corrected = await dm('!eDiT SaVe a Science note: Read about NaCl instead.', 'Study Bridge preview:',
    { replyTo: forced.response.id });
  await preview.getByText('Read about NaCl instead · Science', { exact: true }).waitFor();
  await dm('!cAnCeL', /cancelled/i, { replyTo: corrected.response.id });
  await preview.waitFor({ state: 'hidden' });
  assert.deepEqual(await work(), afterEdit, 'Editing and cancelling a forced review never writes');
  console.log('PASS mode changes invalidate previews; Instant saves one standalone task, supports undo, and honors !review');

  const voiceTranscript = 'Save a Chemistry note: Keep pH and NaCl unchanged.';
  await discord.getByText('Local English voice transcription is ready.', { exact: true }).waitFor();
  const captureVoice = await dm('', /Study Bridge preview:/i, { voice: { transcript: voiceTranscript } });
  assert.ok(captureVoice.response.content.includes(voiceTranscript), 'Discord shows the transcribed request');
  assert.match(captureVoice.response.content, /Save a note in Write/i);
  await preview.getByText('Keep pH and NaCl unchanged · Chemistry', { exact: true }).waitFor();
  assert.deepEqual(await work(), afterEdit, 'A voice note does not save in Instant mode before confirmation');
  assert.equal((await read()).resumeApp, 'connect', 'A voice capture does not open Write before confirmation');
  const voiceConfirmation = await dm('!cOnFiRm', 'Note saved.', { replyTo: captureVoice.response.id });
  await windowFor('Write').waitFor();
  const afterVoice = await work();
  const newDrafts = afterVoice.drafts.filter(item => !afterEdit.drafts.some(draft => draft.id === item.id));
  assert.equal(newDrafts.length, 1);
  assert.equal(afterVoice.drafts.length, afterEdit.drafts.length + 1);
  assert.equal(newDrafts[0].body, 'Keep pH and NaCl unchanged.');
  assert.deepEqual(afterVoice.tasks, afterEdit.tasks);
  assert.deepEqual(afterVoice.focus, afterEdit.focus);
  await assertDenied('Replayed voice confirmation', [['!confirm', { id: voiceConfirmation.id, replyTo: captureVoice.response.id }]], afterVoice);

  await launch('Connect');
  await openDiscord();
  await assertMode('instant');
  const beforeVoiceNavigationRequests = (await readRequests()).length;
  const navigationTranscript = 'oPeN StUdY';
  const navigationVoice = await dm('', /Study Bridge preview:/i, { voice: { transcript: navigationTranscript, raw: true } });
  assert.ok(navigationVoice.response.content.includes(navigationTranscript), 'Discord shows the raw event’s transcript');
  assert.match(navigationVoice.response.content, /Open study/i, 'Discord shows the proposed navigation');
  await preview.getByText(/Open Study on the PC/i).waitFor();
  assert.equal(await windowFor('Study').count(), 0, 'Voice navigation cannot open Study before approval');
  assert.equal((await read()).resumeApp, 'connect');
  assert.deepEqual(await work(), afterVoice);
  await dm('!cOnFiRm', /Opened study/i, { replyTo: navigationVoice.response.id });
  await windowFor('Study').waitFor();
  assert.equal((await read()).resumeApp, 'study');
  assert.deepEqual(await work(), afterVoice, 'Confirming navigation does not write study data');
  await dm('!confirm', 'Reply to the current Study Bridge preview or receipt', { replyTo: navigationVoice.response.id });
  assert.deepEqual((await readRequests()).slice(beforeVoiceNavigationRequests), ['propose', 'confirm'],
    'Only the current voice preview can dispatch confirmation to the renderer');
  const pipeline = await voiceEvents();
  assert.deepEqual(pipeline.map(event => event.stage), ['fetch', 'decode', 'transcribe', 'fetch', 'decode', 'transcribe']);
  assert.equal(new Set(pipeline.map(event => event.id)).size, 2);
  console.log('PASS SDK and uncached native voice DMs show transcript and action, then apply once after approval');

  await launch('Connect');
  await openDiscord();
  const beforeLock = await dm('!review Save a Science note: Discard this preview at lock.', 'Study Bridge preview:');
  await preview.getByText('Discard this preview at lock · Science', { exact: true }).waitFor();
  await pc.keyboard.press('Control+Backslash');
  await button(pc, 'Exit Focus Lock').waitFor();
  await preview.waitFor({ state: 'hidden' });
  await assertDenied('While Focus Lock is active',
    [[request], ['!confirm', { replyTo: beforeLock.response.id }], ['', { voice: { transcript: voiceTranscript } }]], afterVoice);
  await button(pc, 'Exit Focus Lock').click();
  await button(pc, 'Exit Focus Lock').waitFor({ state: 'hidden' });
  await pc.waitForFunction(() => globalThis.stillvoiceDesktop.studyAvailable());
  await dm('!confirm', 'Reply to the current Study Bridge preview or receipt', { replyTo: beforeLock.response.id });
  assert.deepEqual(await work(), afterVoice, 'Unlocking does not resurrect a pre-lock preview');

  const beforeRevoke = await dm('!review Save a Science note: Discard this preview at revocation.', 'Study Bridge preview:');
  await preview.getByText('Discard this preview at revocation · Science', { exact: true }).waitFor();
  await button(discord, 'Revoke Discord account').click();
  await status('No Discord account approved.').waitFor();
  await preview.waitFor({ state: 'hidden' });
  await assertDenied('After revoking the Discord account',
    [[request], ['!confirm', { replyTo: beforeRevoke.response.id }], ['', { voice: { transcript: voiceTranscript } }]], afterVoice);
  assert.deepEqual(await voiceEvents(), pipeline, 'Locked and revoked phone requests never download an attachment');
  await pair('!pair');
  await button(discord, 'Approve Discord account').click();
  await status('Approved account: study_acceptance.').waitFor();
  await assertMode('review');
  const beforePet = await readRequests();
  const help = await dm('!help', /Companion:/);
  assert.match(help.response.content, /Open Study/);
  await dm('!pet', /beside your study/);
  assert.deepEqual(await readRequests(), beforePet, '!pet does not dispatch a study action');
  assert.deepEqual(errors, [], 'No renderer errors should occur during the acceptance flow');
  console.log('PASS Focus Lock and revocation clear pending previews, deny DMs, and re-pairing resets to Review');
} finally {
  try { await electron?.close(); }
  finally { await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 }); }
}
