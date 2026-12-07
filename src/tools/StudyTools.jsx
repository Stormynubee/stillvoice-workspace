import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Delete, Download, Eye, EyeOff, FileText, Plus, Trash2, Upload } from 'lucide-react'
import { calculate, csv, parseDeck, parseLabEntry, toolList, toolValue } from './tool-data.mjs'
import { download, filename, localDate, newId, setTool } from './tool-shared.js'
import CitationLink from './CitationLink.jsx'

const KEYS = ['(', ')', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '^', '=']
const KEY_NAMES = { '(': 'Open parenthesis', ')': 'Close parenthesis', '%': 'Percent', '÷': 'Divide', '×': 'Multiply', '−': 'Subtract', '+': 'Add', '.': 'Decimal point', '^': 'Power', '=': 'Calculate' }

export function Calculator({ state, update }) {
  const expression = toolValue(state, 'expression', '')
  const history = toolList(state, 'calculationHistory')
  const [notice, setNotice] = useState('')

  function change(value) {
    setNotice('')
    setTool(update, 'expression', value.slice(0, 160))
  }

  function submit(event) {
    event?.preventDefault()
    try {
      const result = calculate(expression)
      update((previous) => ({ ...previous, tools: { ...previous.tools, expression: String(result), calculationHistory: [
        { id: newId(), expression, result }, ...toolList(previous, 'calculationHistory'),
      ].slice(0, 25) } }))
      setNotice(`Answer: ${result}`)
    } catch (error) {
      setNotice(error.message)
    }
  }

  return (
    <section className="tool-page tool-calculator" aria-label="Calculator">
      <form className="tool-card" onSubmit={submit}>
        <label className="tool-field">Expression<input className="tool-expression" maxLength={160} inputMode="decimal" value={expression} onChange={(event) => change(event.target.value)} placeholder="0" /></label>
        <div className="tool-actions tool-calculator-controls">
          <button className="button secondary" type="button" onClick={() => change('')}>Clear</button>
          <button className="button secondary" type="button" aria-label="Delete last character" onClick={() => change(expression.slice(0, -1))}><Delete size={20} aria-hidden="true" /></button>
        </div>
        <div className="tool-calculator-grid">
          {KEYS.map((key) => <button key={key} type={key === '=' ? 'submit' : 'button'} className={`button ${key === '=' ? '' : 'secondary'}`} aria-label={KEY_NAMES[key] || key} onClick={key === '=' ? undefined : () => change(expression + key)}>{key}</button>)}
        </div>
        <p className="tool-status" role="status">{notice}</p>
      </form>
      {history.length > 0 && <div className="tool-section">
        <div className="tool-toolbar"><h3>History</h3><button className="button secondary" onClick={() => setTool(update, 'calculationHistory', [])}>Clear history</button></div>
        {history.map((entry) => <button key={entry.id} className="button secondary tool-history-item" onClick={() => change(String(entry.result))}><span>{entry.expression}</span><strong>{entry.result}</strong></button>)}
      </div>}
    </section>
  )
}

export function Flashcards({ state, update, openSource, passageStatus }) {
  const cards = toolList(state, 'cards')
  const [selectedId, setSelectedId] = useState(state.tools?.activeCardId ?? '')
  const [answerVisible, setAnswerVisible] = useState(false)
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [notice, setNotice] = useState('')
  const [removed, setRemoved] = useState(null)
  const uploadInput = useRef(null)
  const index = Math.max(0, cards.findIndex((card) => card.id === selectedId))
  const current = cards[index]

  function select(nextCard) {
    setSelectedId(nextCard?.id || '')
    setAnswerVisible(false)
  }

  function add(event) {
    event.preventDefault()
    if (!front.trim() || !back.trim() || cards.length >= 200) return
    const card = { id: newId(), front: front.trim(), back: back.trim() }
    setTool(update, 'cards', (previous) => [...(Array.isArray(previous) ? previous : []), card].slice(0, 200))
    setFront('')
    setBack('')
    select(card)
    setNotice('Card added.')
  }

  async function importCards(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 1000000) throw new Error('Choose a flashcard deck under 1 MB.')
      const incoming = parseDeck(await file.text(), newId).slice(0, 200 - cards.length)
      if (!incoming.length) throw new Error('The deck has no usable new cards, or your workspace is full.')
      setTool(update, 'cards', (previous) => [...(Array.isArray(previous) ? previous : []), ...incoming].slice(0, 200))
      setNotice(`${incoming.length} ${incoming.length === 1 ? 'card' : 'cards'} imported.`)
      select(incoming[0])
    } catch (error) {
      setNotice(error instanceof SyntaxError ? 'Choose an exported JSON flashcard deck.' : error.message)
    }
  }

  return (
    <section className="tool-page" aria-label="Flashcards">
      <div className="tool-toolbar">
        <button className="button secondary" onClick={() => uploadInput.current?.click()}><Upload size={17} aria-hidden="true" /> Import deck</button>
        <input ref={uploadInput} type="file" accept=".json,application/json" hidden onChange={importCards} aria-label="Import a JSON flashcard deck" />
        <button className="button secondary" disabled={!cards.length} onClick={() => download(JSON.stringify({ cards }, null, 2), 'flashcards.json', 'application/json')}><Download size={17} aria-hidden="true" /> Export deck</button>
      </div>
      {current ? <div className="tool-card tool-flashcard">
        <div className="tool-toolbar"><span className="tool-muted">Card {index + 1} of {cards.length}</span><button className="button secondary tool-icon" aria-label="Remove this flashcard" onClick={() => {
          setRemoved(current)
          setTool(update, 'cards', (previous) => previous.filter((card) => card.id !== current.id))
          select(cards[index + 1] || cards[index - 1])
          setNotice('Card removed.')
        }}><Trash2 size={17} aria-hidden="true" /></button></div>
        <p className="tool-card-front">{current.front}</p>
        {answerVisible && <p className="tool-card-answer" role="status">{current.back}</p>}
        <CitationLink key={current.id} citation={current.citation} openSource={openSource} />
        <div className="tool-toolbar">
          <button type="button" data-voice-nav={'cards-previous:' + cards[index - 1]?.id} className="button secondary" disabled={index === 0}
            onClick={() => select(cards[index - 1])}><ArrowLeft size={17} aria-hidden="true" /> Previous</button>
          <button type="button" data-voice-nav={'cards-answer:' + current.id} className="button" aria-expanded={answerVisible}
            onClick={() => setAnswerVisible((visible) => !visible)}>{answerVisible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}{answerVisible ? 'Hide answer' : 'Show answer'}</button>
          <button type="button" data-voice-nav={'cards-next:' + cards[index + 1]?.id} className="button secondary" disabled={index >= cards.length - 1}
            onClick={() => select(cards[index + 1])}>Next <ArrowRight size={17} aria-hidden="true" /></button>
        </div>
      </div> : <div className="tool-empty"><p>Add a question and answer to start a deck.</p></div>}
      {passageStatus && <p className="tool-status" role="status">{passageStatus}</p>}
      <div className="tool-toolbar"><p className="tool-status" role="status">{notice}</p>{removed && <button className="button secondary" onClick={() => {
        setTool(update, 'cards', (previous) => [...previous, removed].slice(0, 200))
        select(removed)
        setRemoved(null)
        setNotice('Card restored.')
      }}>Undo remove</button>}</div>
      <form className="tool-section" onSubmit={add}>
        <h3>Add a card</h3>
        <label className="tool-field">Question or prompt<textarea rows={2} maxLength={500} value={front} onChange={(event) => setFront(event.target.value)} required /></label>
        <label className="tool-field">Answer<textarea rows={3} maxLength={1500} value={back} onChange={(event) => setBack(event.target.value)} required /></label>
        <button className="button" disabled={!front.trim() || !back.trim() || cards.length >= 200}><Plus size={17} aria-hidden="true" /> Add card</button>
        {cards.length >= 200 && <p className="tool-muted">The workspace stores up to 200 cards.</p>}
      </form>
    </section>
  )
}

const JOURNAL_FIELDS = [
  ['question', 'Research question'], ['method', 'Method'], ['observations', 'Observations'], ['conclusion', 'Conclusion'],
]

export function LabNotebook({ state, update, saveToJournal }) {
  const entries = toolList(state, 'labEntries')
  const selectedId = toolValue(state, 'labSelected', '')
  const selected = entries.find((entry) => entry.id === selectedId) || entries[0]
  const [notice, setNotice] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const upload = useRef(null)

  function addEntry(entry, message) {
    update((previous) => {
      const existing = toolList(previous, 'labEntries')
      if (existing.length >= 50) return previous
      return { ...previous, tools: { ...previous.tools, labSelected: entry.id, labEntries: [entry, ...existing] } }
    })
    setConfirmRemove(false)
    setNotice(message)
  }

  function create() {
    const entry = { id: newId(), title: 'Untitled experiment', date: localDate(), readings: [] }
    addEntry(entry, 'Entry created.')
    if (saveToJournal && entries.length < 50) void link(entry)
  }

  async function link(entry) {
    try {
      await saveToJournal({ kind: 'lab', targetId: entry.id, title: entry.title })
      setNotice('Experiment saved in Journal.')
    } catch (error) {
      setNotice(error.message || 'The experiment could not be linked.')
    }
  }

  async function importEntry(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 200000) throw new Error('Choose a notebook entry under 200 KB.')
      addEntry(parseLabEntry(await file.text(), localDate(), newId), 'Experiment imported.')
    } catch (error) {
      setNotice(error instanceof SyntaxError ? 'Choose a valid lab notebook JSON entry.' : error.message)
    }
  }

  function patch(fields) {
    setTool(update, 'labEntries', (previous) => previous.map((entry) => {
      if (entry.id !== selected.id) return entry
      return { ...entry, ...(typeof fields === 'function' ? fields(entry) : fields) }
    }))
  }

  function exportNote() {
    const notes = JOURNAL_FIELDS.map(([key, label]) => `## ${label}\n\n${selected[key] || ''}`).join('\n\n')
    const readings = (selected.readings || []).map((row) => `- ${row.label}: ${row.value}${row.unit ? ` ${row.unit}` : ''}`).join('\n')
    download(`# ${selected.title}\n\n${selected.date}\n\n${notes}\n\n## Measurements\n\n${readings}\n`, `${filename(selected.title, 'Experiment')}.md`, 'text/markdown')
  }

  return (
    <section className="tool-page" aria-label="Lab Notebook">
      <div className="tool-toolbar">
        <button className="button" onClick={create} disabled={entries.length >= 50}><Plus size={17} aria-hidden="true" /> New experiment</button>
        <button className="button secondary" disabled={entries.length >= 50} onClick={() => upload.current?.click()}><Upload size={17} aria-hidden="true" /> Import entry</button>
        <input ref={upload} type="file" accept=".json,application/json" hidden onChange={importEntry} aria-label="Import a lab notebook entry" />
        {entries.length > 0 && <label className="tool-field tool-flex-field">Experiment<select value={selected?.id || ''} onChange={(event) => { setTool(update, 'labSelected', event.target.value); setConfirmRemove(false); setNotice('') }}>
          {entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.title || 'Untitled experiment'}</option>)}
        </select></label>}
      </div>
      {!selected && <div className="tool-empty"><FileText size={25} aria-hidden="true" /><p>Create an experiment to record your method and measurements.</p></div>}
      {selected && <>
        <div className="tool-card tool-section">
          <div className="tool-toolbar tool-inline-fields">
            <label className="tool-field tool-flex-field">Title<input value={selected.title} maxLength={120} onChange={(event) => patch({ title: event.target.value })} /></label>
            <label className="tool-field">Date<input type="date" value={selected.date} onChange={(event) => patch({ date: event.target.value })} /></label>
          </div>
          {JOURNAL_FIELDS.map(([key, label]) => (
            <label className="tool-field" key={key}>{label}<textarea rows={key === 'question' ? 2 : 3} maxLength={2500} value={selected[key] || ''} onChange={(event) => patch({ [key]: event.target.value })} /></label>
          ))}
        </div>
        <div className="tool-section">
          <div className="tool-toolbar"><h3>Measurements</h3><button className="button secondary" disabled={(selected.readings?.length || 0) >= 80} onClick={() => patch((entry) => ({ readings: [...(entry.readings || []), { id: newId(), label: '', value: '', unit: '' }] }))}><Plus size={16} aria-hidden="true" /> Add measurement</button></div>
          {(selected.readings || []).map((row, index) => (
            <div className="tool-measurement" key={row.id} role="group" aria-label={`Measurement ${index + 1}`}>
              {['label', 'value', 'unit'].map((key) => <label className="tool-field" key={key}>{key === 'label' ? 'Label' : key === 'value' ? 'Value' : 'Unit'}<input
                value={row[key]} maxLength={key === 'label' ? 150 : 40} onChange={(event) => { const value = event.target.value; patch((entry) => ({ readings: entry.readings.map((item) => item.id === row.id ? { ...item, [key]: value } : item) })) }}
              /></label>)}
              <button className="button secondary tool-icon" aria-label={`Remove measurement ${index + 1}`} onClick={() => patch((entry) => ({ readings: entry.readings.filter((item) => item.id !== row.id) }))}><Trash2 size={17} aria-hidden="true" /></button>
            </div>
          ))}
        </div>
        <div className="tool-toolbar">
          {saveToJournal && <button className="button secondary" data-gesture onClick={() => void link(selected)}>Save experiment to Journal</button>}
          <button className="button secondary" onClick={exportNote}><Download size={17} aria-hidden="true" /> Notes (.md)</button>
          <button className="button secondary" disabled={!selected.readings?.length} onClick={() => download(csv([['Measurement', 'Value', 'Unit'], ...selected.readings.map((row) => [row.label, row.value, row.unit])]), `${filename(selected.title, 'Experiment')}.csv`, 'text/csv')}><Download size={17} aria-hidden="true" /> Data (.csv)</button>
          <button className="button secondary" onClick={() => download(JSON.stringify({ entry: selected }, null, 2), `${filename(selected.title, 'Experiment')}.json`, 'application/json')}>Backup entry</button>
          {confirmRemove ? <>
            <button className="button secondary" onClick={() => {
              setTool(update, 'labEntries', (previous) => previous.filter((entry) => entry.id !== selected.id))
              setConfirmRemove(false)
              setNotice('Experiment removed.')
            }}>Confirm removal</button>
            <button className="button secondary" onClick={() => setConfirmRemove(false)}>Cancel</button>
          </> : <button className="button secondary" onClick={() => setConfirmRemove(true)}>Remove entry</button>}
        </div>
      </>}
      <p className="tool-status" role="status">{notice}</p>
    </section>
  )
}
