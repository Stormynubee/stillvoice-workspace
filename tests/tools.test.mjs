import assert from 'node:assert/strict'
import test from 'node:test'
import { calculate, csv, parseDeck, parseLabEntry, savePosition, toolList, toolValue } from '../src/tools/tool-data.mjs'
import { localReadbackVoice, readbackChunks } from '../src/tools/reader-speech.mjs'

test('calculates precedence, parentheses, right-associative powers and percentages', () => {
  assert.equal(calculate('2 + 3 × 4'), 14)
  assert.equal(calculate('(2 + 3) × 4'), 20)
  assert.equal(calculate('2^3^2'), 512)
  assert.equal(calculate('-2^2'), -4)
  assert.equal(calculate('200 × 15%'), 30)
  assert.equal(calculate('2×10e2'), 2000)
})

test('rejects incomplete expressions, executable text, and non-finite math', () => {
  for (const input of ['3 +', '2 3', 'NaN', '2; alert(1)', '1 ÷ 0', '2^1024']) {
    assert.throws(() => calculate(input), /valid|finite/, input)
  }
})

test('exports literal CSV cells, escaping quotes and spreadsheet formulas', () => {
  assert.equal(csv([['a,b', '"sample"', '=SUM(B2)', ' +10', 'ordinary']]),
    '"a,b","""sample""","\'=SUM(B2)","\' +10","ordinary"\r\n')
})

test('imports only usable flashcards and assigns independent new IDs', () => {
  let id = 0
  const cards = parseDeck(JSON.stringify({ cards: [{ id: 'external', front: '  Atom  ', back: ' Unit ' }, { front: '', back: 'Blank' }, null] }), () => `new-${++id}`)
  assert.deepEqual(cards, [{ id: 'new-1', front: 'Atom', back: 'Unit' }])
  assert.throws(() => parseDeck('{"cards":{}}'), /flashcard/)
})

test('uses safe defaults for absent or malformed saved tool data', () => {
  assert.deepEqual(toolList({}, 'cards'), [])
  assert.deepEqual(toolList({ tools: { cards: 'old' } }, 'cards'), [])
  assert.equal(toolValue({ tools: { expression: 123 } }, 'expression', ''), '')
  assert.equal(toolValue({ tools: { expression: '2+3' } }, 'expression', ''), '2+3')
})

test('imports a lab entry as a new record without trusting foreign IDs or dates', () => {
  let nextId = 0
  const imported = parseLabEntry(JSON.stringify({ entry: { id: 'old', title: ' Cooling ', date: '2026-02-30', readings: [{ id: 'old-row', label: 'Cloth', value: 23.1, unit: 'C' }, { value: {} }] } }), '2026-12-05', () => `new-${++nextId}`)
  assert.deepEqual(imported, { id: 'new-1', title: 'Cooling', date: '2026-12-05', question: '', method: '', observations: '', conclusion: '', readings: [{ id: 'new-2', label: 'Cloth', value: '23.1', unit: 'C' }] })
  assert.throws(() => parseLabEntry('{"entry":[1,2]}', '2026-12-05'), /notebook/)
})

test('normalizes board positions including degenerate drawing bounds', () => {
  assert.deepEqual(savePosition(500, 250, { left: 0, top: 0, width: 1000, height: 500 }), [50, 50])
  assert.deepEqual(savePosition(-2, 200, { left: 0, top: 0, width: 800, height: 100 }), [0, 100])
  assert.equal(savePosition(2, 3, { left: 0, top: 0, width: 0, height: 0 }), null)
})

test('selects only a local voice, preferring the reader language', () => {
  const remote = { localService: false, lang: 'en-GB', default: true }
  const localFrench = { localService: true, lang: 'fr-FR', default: true }
  const localEnglish = { localService: true, lang: 'en-US', default: false }
  assert.equal(localReadbackVoice([remote]), undefined)
  assert.equal(localReadbackVoice([remote, localFrench, localEnglish], 'en-IN'), localEnglish)
  assert.equal(localReadbackVoice([remote, localFrench, localEnglish], 'de-DE'), localFrench)
})

test('makes bounded readback chunks without splitting Unicode characters', () => {
  assert.deepEqual(readbackChunks('  Rain stopped.\nWe went outside.  ', 18), ['Rain stopped.', 'We went outside.'])
  assert.deepEqual(readbackChunks('𑁍𑁍𑁍𑁍𑁍𑁍𑁍𑁍𑁍', 8), ['𑁍𑁍𑁍𑁍', '𑁍𑁍𑁍𑁍', '𑁍'])
  assert.deepEqual(readbackChunks('  '), [])
})
