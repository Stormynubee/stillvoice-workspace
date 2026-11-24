import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const APP_IDS = ['files', 'reader', 'calculator', 'recorder', 'flashcards', 'whiteboard', 'lab']
const testEntry = `
  import React, { useEffect, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import Tools from './src/tools/Tools.jsx';
  const fixture = { drafts: [{ id: 'example', title: 'Biology', body: 'The cell is the basic unit of life.' }], activeDraftId: 'example' };
  function TestWorkspace() {
    const [state, update] = useState(() => JSON.parse(localStorage.getItem('tool-test-state') || 'null') || fixture);
    const [app, openApp] = useState('files');
    const [recorderActivity, setRecorderActivity] = useState(false);
    useEffect(() => { localStorage.setItem('tool-test-state', JSON.stringify(state)); }, [state]);
    return <><nav>{${JSON.stringify(APP_IDS)}.map(id => <button key={id} onClick={() => openApp(id)}>{id}</button>)}</nav>
      <output>Mic fixture: {recorderActivity ? 'on' : 'off'}</output>
      {app === 'write' ? <p>Write opened</p> : <Tools app={app} state={state} update={update} openApp={openApp} selectDraft={id => update(previous => ({...previous, activeDraftId: id}))} onRecorderActivity={setRecorderActivity} />}</>;
  }
  createRoot(document.getElementById('test-root')).render(<TestWorkspace />);
`

function tinyPdf() {
  const illustration = 'BT /F1 18 Tf 30 100 Td (Local PDF example) Tj ET\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${illustration.length} >>\nstream\n${illustration}endstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((object, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((offset) => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n` })
  return Buffer.from(`${pdf}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${xref}\n%%EOF\n`)
}

const require = createRequire(import.meta.url)
const workerPath = require.resolve('pdfjs-dist/build/pdf.worker.min.mjs')
const workerSource = await readFile(workerPath, 'utf8')
const bundle = await build({
  stdin: { contents: testEntry, resolveDir: process.cwd(), loader: 'jsx' },
  jsx: 'automatic',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  outdir: 'tools-e2e-bundle',
  plugins: [{
    name: 'tool-browser-local-worker',
    setup(builder) {
      builder.onResolve({ filter: /pdf\.worker\.min\.mjs\?url$/ }, () => ({ path: 'pdf-worker', namespace: 'test-worker' }))
      builder.onLoad({ filter: /^pdf-worker$/, namespace: 'test-worker' }, () => ({
        contents: `export default URL.createObjectURL(new Blob([${JSON.stringify(workerSource)}], { type: 'application/javascript' }))`,
        loader: 'js',
      }))
    },
  }],
})

const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args }).catch(() => chromium.launch({ headless: true, args }))
  const context = await browser.newContext({ permissions: ['microphone'], acceptDownloads: true })
  await context.route('https://tools.workspace.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/__tools__') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Tools test</title><link rel="stylesheet" href="/suite.css"><div id="test-root"></div><script type="module" src="/suite.js"></script></html>' })
      return
    }
    const suffix = path === '/suite.css' ? '.css' : path === '/suite.js' ? '.js' : ''
    const output = suffix && bundle.outputFiles.find((file) => file.path.endsWith(suffix))
    if (output) await route.fulfill({ contentType: suffix === '.css' ? 'text/css' : 'text/javascript', body: output.text })
    else await route.abort()
  })
  const page = await context.newPage()
  await page.goto('https://tools.workspace.test/__tools__')
  const open = (name) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const show = (label) => page.getByText(label, { exact: true }).waitFor()

  await show('Biology')
  await button('Read').click()
  await show('The cell is the basic unit of life.')
  await page.locator('input[type=file]').setInputFiles({ name: 'reading.md', mimeType: 'text/markdown', buffer: Buffer.from('Plant cells contain chloroplasts.') })
  await show('Plant cells contain chloroplasts.')
  await page.locator('input[type=file]').setInputFiles({ name: 'local.pdf', mimeType: 'application/pdf', buffer: tinyPdf() })
  await show('Page 1 of 1')
  await page.getByText('Page 1 text', { exact: true }).click()
  await show('Local PDF example')

  await open('calculator')
  await page.getByRole('textbox', { name: 'Expression', exact: true }).fill('15% × 200')
  await button('Calculate').click()
  await show('Answer: 30')

  await open('flashcards')
  await page.getByRole('textbox', { name: 'Question or prompt', exact: true }).fill('What part contains DNA?')
  await page.getByRole('textbox', { name: 'Answer', exact: true }).fill('Nucleus')
  await button('Add card').click()
  await button('Show answer').click()
  await show('Nucleus')
  await page.locator('input[type=file]').setInputFiles({ name: 'more.json', mimeType: 'application/json', buffer: Buffer.from('{"cards":[{"front":"Centrosome?","back":"MTOC"}]}') })
  await show('Centrosome?')

  await open('whiteboard')
  await page.getByRole('textbox', { name: 'Text note', exact: true }).fill('Cell sketch')
  await button('Add note').click()
  const area = page.locator('.tool-board')
  await area.evaluate((board) => board.scrollIntoView({ block: 'center' }))
  const bounds = await area.boundingBox()
  const startY = Math.max(20, bounds.y + 35)
  await page.mouse.move(bounds.x + 42, startY)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 150, startY + 59, { steps: 8 })
  await page.mouse.up()
  await page.getByRole('img', { name: 'Drawing area with 2 items. Add a text note below using the keyboard.' }).waitFor()
  const png = page.waitForEvent('download')
  await button('Save PNG').click()
  assert.equal((await png).suggestedFilename(), 'whiteboard.png')

  await open('lab')
  await button('New experiment').click()
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Evaporation test')
  await button('Add measurement').click()
  await page.getByRole('textbox', { name: 'Value', exact: true }).fill('23.1')
  const data = page.waitForEvent('download')
  await button('Data (.csv)').click()
  assert.equal((await data).suggestedFilename(), 'Evaporation test.csv')
  await page.locator('input[type=file]').setInputFiles({ name: 'entry.json', mimeType: 'application/json', buffer: Buffer.from('{"entry":{"title":"Imported test","readings":[{"label":"Air","value":22,"unit":"C"}]}}') })
  await show('Experiment imported.')
  assert.equal(await page.getByRole('textbox', { name: 'Value', exact: true }).inputValue(), '22')

  await open('recorder')
  await page.getByRole('textbox', { name: 'Recording title', exact: true }).fill('Synthetic sample')
  await button('Record audio').click()
  await show('Mic fixture: on')
  await show('0:01')
  await page.evaluate(() => window.dispatchEvent(new Event('stillvoice:stop-microphone')))
  await show('Mic fixture: off')
  await show('Recording saved on this device.')
  await show('Synthetic sample')

  await page.reload()
  await show('local.pdf')
  await open('lab')
  assert.equal(await page.getByRole('textbox', { name: 'Value', exact: true }).inputValue(), '22')
  await open('recorder')
  await show('Synthetic sample')
  await page.setViewportSize({ width: 360, height: 760 })
  for (const name of APP_IDS) {
    await open(name)
    const overflows = await page.locator('.tool-page').evaluate((tool) => tool.scrollWidth > tool.clientWidth + 1)
    assert.equal(overflows, false, `${name} should fit a 360px screen without horizontal overflow`)
  }
  console.log('Browser verification passed for Files, Reader, Calculator, Flashcards, Whiteboard, Lab Notebook, and Recorder.')
} finally {
  await browser?.close()
}
