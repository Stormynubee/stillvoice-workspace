import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createStaticServer, listen } from '../server/index.mjs';
import { createInitialState } from '../src/core/workspace.mjs';

// Scripted browser rehearsals, not a usability trial. The proposal arm uses
// a fixture so no hardware, credentials or paid requests are needed.
const server = createStaticServer();
const port = await listen(server, { host: '127.0.0.1', port: 0 });
const base = `http://127.0.0.1:${port}`;
const title = 'Compare how fast water evaporates in shade and sunlight';
const note = `${title}.`;
const exact = `Save this as a Science note: ${note} Make it a task and start a ten-minute focus session.`;
const ask = 'Turn my science observation into something to do and set aside ten minutes for it';
const modes = ['manual', 'exact', 'proposal fixture'];
const reports = [];
let browser;
try {
  browser = await chromium.launch({ channel: process.env.STILLVOICE_CHROME_CHANNEL || 'chrome', headless: true });
  for (let rotation = 0; rotation < 3; rotation++) {
    for (let step = 0; step < modes.length; step++) {
      const mode = modes[(step + rotation) % modes.length];
      const pcContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      try {
        await pcContext.addInitScript(({ ask, initial }) => {
          if (!localStorage.getItem('stillvoice.workspace.v1')) {
            localStorage.setItem('stillvoice.workspace.v1', JSON.stringify(initial));
          }
          globalThis.studyFixtureCalls = [];
          globalThis.stillvoiceDesktop = {
            studyInterpret(text) {
              globalThis.studyFixtureCalls.push(text);
              return text === ask ? { kind: 'capture', course: 'Science', task: true, minutes: 10 } : null;
            },
          };
        }, { ask, initial: createInitialState() });
        const pc = await pcContext.newPage();
        const phone = await phoneContext.newPage();
        const button = (scope, name) => scope.getByRole('button', { name, exact: true });
        const app = name => pc.getByRole('region', { name: `${name} window`, exact: true });
        const read = () => pc.evaluate(() => JSON.parse(localStorage.getItem('stillvoice.workspace.v1') || '{}'));
        const actions = { pc: 0, phone: 0 };
        const row = { mode, completed: false, corrections: 0, unintended: 0, networkFailures: 0 };
        let started = false;
        const perform = (owner, operation) => { if (started) actions[owner]++; return operation(); };
        const press = (owner, scope, name) => perform(owner, () => button(scope, name).click());
        const enter = (owner, scope, name, value) => perform(owner, () => scope.getByRole('textbox', { name, exact: true }).fill(value));
        async function launch(name) {
          await press('pc', pc.getByRole('navigation', { name: 'Taskbar' }), 'Start');
          const menu = pc.getByRole('region', { name: 'Start menu' });
          await press('pc', menu, 'All apps');
          await press('pc', menu, name);
          await app(name).waitFor();
        }
        await pc.goto(base);
        await press('pc', pc, 'Skip check-in');
        if (mode !== 'manual') {
          await launch('Connect');
          await press('pc', app('Connect'), 'Create pairing code');
          const code = await app('Connect').getByLabel('Pairing code', { exact: true }).textContent();
          await phone.goto(`${base}/phone`);
          await phone.getByLabel('Pairing code from the PC').fill(code);
          await press('phone', phone, 'Request connection');
          await press('pc', app('Connect'), 'Approve connection');
          await phone.getByText('Connected', { exact: true }).waitFor();
        }
        for (const page of [pc, phone]) {
          page.on('requestfailed', request => { if (request.url().includes('/api/pair/')) row.networkFailures++; });
          page.on('response', response => {
            if (response.url().includes('/api/pair/') && response.status() >= 400) row.networkFailures++;
          });
        }
        const before = await read();
        started = true;
        const time = performance.now();
        if (mode === 'manual') {
          await launch('Study');
          await press('pc', app('Study'), 'Add assignment');
          await enter('pc', app('Study'), 'Assignment', title);
          await enter('pc', app('Study'), 'Course', 'Science');
          await press('pc', app('Study').locator('form'), 'Add assignment');
          await press('pc', app('Study'), `Open draft for ${title}`);
          await enter('pc', app('Write'), 'Draft', note);
          await launch('Focus');
          await press('pc', app('Focus'), 'Timer');
          await press('pc', app('Focus'), 'Edit durations');
          actions.pc++;
          await app('Focus').getByLabel('Timer minutes').fill('10');
          await press('pc', app('Focus'), 'Save durations');
          await press('pc', app('Focus'), 'Start');
        } else {
          if (mode === 'exact') await enter('phone', phone, 'Study request', exact);
          else {
            await enter('phone', phone, 'Study request', `Ask: ${ask}`);
            actions.phone++;
            await phone.getByText('Separate note and model help', { exact: true }).click();
            await enter('phone', phone, 'Separate note', note);
          }
          await press('phone', phone, 'Preview request');
          const preview = phone.getByRole('region', { name: 'Study Bridge preview' });
          await preview.getByText(`${title} · Science`, { exact: true }).waitFor();
          assert.deepEqual(await read(), before, 'Nothing may be saved before confirmation');
          await press('phone', preview, 'Confirm Study action');
          await phone.getByText('Note and linked Study task saved. Focus started.', { exact: true }).waitFor();
        }
        row.ms = Math.round(performance.now() - time);
        const after = await read();
        const drafts = after.drafts?.filter(draft => !before.drafts?.some(item => item.id === draft.id)) ?? [];
        const tasks = after.tasks?.filter(task => !before.tasks?.some(item => item.id === task.id)) ?? [];
        row.unintended = Math.max(0, drafts.length - 1) + Math.max(0, tasks.length - 1);
        assert.equal(row.unintended, 0);
        assert.equal(drafts.length, 1);
        assert.equal(tasks.length, 1);
        assert.equal(drafts[0].body, note);
        assert.equal(tasks[0].title, title);
        assert.equal(tasks[0].course, 'Science');
        assert.equal(tasks[0].draftId, drafts[0].id);
        assert.equal(after.focus.status, 'running');
        assert.equal(after.focus.durationMs, 600_000);
        assert.deepEqual(await pc.evaluate(() => globalThis.studyFixtureCalls), mode === 'proposal fixture' ? [ask] : []);
        row.completed = true;
        reports.push({ ...row, ...actions });
        console.log(JSON.stringify({ run: rotation + 1, ...row, ...actions }));
      } finally {
        await phoneContext.close();
        await pcContext.close();
      }
    }
  }
  for (const mode of modes) {
    const rows = reports.filter(row => row.mode === mode);
    const median = key => rows.map(row => row[key]).sort((a, b) => a - b)[1];
    console.log(`${mode}: ${rows.filter(row => row.completed).length}/${rows.length} completed; median ${median('ms')} ms, `
      + `${median('pc')} PC + ${median('phone')} phone actions; `
      + `${rows.reduce((n, row) => n + row.corrections, 0)} corrections, `
      + `${rows.reduce((n, row) => n + row.unintended, 0)} unintended actions, `
      + `${rows.reduce((n, row) => n + row.networkFailures, 0)} network failures.`);
  }
} finally {
  await browser?.close();
  server.close();
}
