import { useRef, useState } from 'react'
import { Download, Plus, Undo2, Upload } from 'lucide-react'
import { savePosition, toolList } from './tool-data.mjs'
import { download, newId, setTool } from './tool-shared.js'

const WIDTH = 600
const HEIGHT = 350
const LIMIT = 120
const INKS = [['Forest', '#235a49'], ['Indigo', '#354989'], ['Rust', '#934336']]
const DEFAULT_INK = INKS[0][1]

function boardCoordinates([x, y]) {
  return [x * WIDTH / 100, y * HEIGHT / 100]
}

function inkValid(color) {
  return INKS.some(([, ink]) => ink === color)
}

function noteLines(text) {
  return text.trim().match(/.{1,20}(?:\s|$)|.{1,20}/gu)?.map((line) => line.trim()) || []
}

function noteOrigin(index) {
  return [16 + (index % 4) * 145, 18 + Math.floor(index / 4) * 104]
}

function drawBoardPng(objects) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * 2
  canvas.height = HEIGHT * 2
  const brush = canvas.getContext('2d')
  brush.scale(2, 2)
  brush.fillStyle = '#fbfaf5'
  brush.fillRect(0, 0, WIDTH, HEIGHT)
  let noteIndex = 0
  for (const item of objects) {
    if (item.kind === 'stroke') {
      const points = item.points.map(boardCoordinates)
      brush.strokeStyle = item.ink
      brush.fillStyle = item.ink
      brush.lineCap = 'round'
      brush.lineJoin = 'round'
      brush.lineWidth = 3.5
      brush.beginPath()
      if (points.length === 1) {
        brush.arc(...points[0], 1.75, 0, Math.PI * 2)
        brush.fill()
      } else {
        brush.moveTo(...points[0])
        points.slice(1).forEach((point) => brush.lineTo(...point))
        brush.stroke()
      }
    } else {
      const [x, y] = noteOrigin(noteIndex++)
      brush.fillStyle = '#f3e5bc'
      brush.fillRect(x, y, 132, 84)
      brush.fillStyle = '#272c26'
      brush.font = '11px sans-serif'
      noteLines(item.text).slice(0, 5).forEach((line, index) => brush.fillText(line, x + 8, y + 17 + 13 * index, 116))
    }
  }
  canvas.toBlob((blob) => { if (blob) download(blob, 'whiteboard.png') }, 'image/png')
}

function importObjects(source) {
  const records = JSON.parse(source)?.objects
  if (!Array.isArray(records)) throw new Error('Choose an exported whiteboard file.')
  let notes = 0
  return records.slice(0, LIMIT).flatMap((record) => {
    if (record?.kind === 'note' && typeof record.text === 'string' && record.text.trim() && notes < 12) {
      notes++
      return [{ id: newId(), kind: 'note', text: record.text.trim().slice(0, 86) }]
    }
    if (record?.kind !== 'stroke' || !Array.isArray(record.points)) return []
    const points = record.points.slice(0, 240).filter((point) => Array.isArray(point) && point.length === 2 && point.every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 100))
    return points.length ? [{ id: newId(), kind: 'stroke', ink: inkValid(record.ink) ? record.ink : DEFAULT_INK, points }] : []
  })
}

export default function Whiteboard({ state, update }) {
  const objects = toolList(state, 'boardObjects')
  const [ink, setInk] = useState(DEFAULT_INK)
  const [preview, setPreview] = useState(null)
  const [note, setNote] = useState('')
  const [notice, setNotice] = useState('')
  const [clearPending, setClearPending] = useState(false)
  const importInput = useRef(null)
  const capture = useRef(null)
  const notes = objects.filter((item) => item.kind === 'note')

  function append(item) {
    setTool(update, 'boardObjects', (previous) => [...(Array.isArray(previous) ? previous : []), item].slice(0, LIMIT))
  }

  function startStroke(event) {
    if (event.button !== 0 || capture.current || objects.length >= LIMIT) return
    const point = savePosition(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
    if (!point) return
    event.preventDefault()
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* Pointer capture can end before the event is handled. */ }
    capture.current = { id: event.pointerId, item: { id: newId(), kind: 'stroke', ink, points: [point] } }
    setPreview(capture.current.item)
  }

  function moveStroke(event) {
    const active = capture.current
    if (active?.id !== event.pointerId || active.item.points.length >= 240) return
    const point = savePosition(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
    if (!point) return
    const last = active.item.points.at(-1)
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.4) return
    active.item = { ...active.item, points: [...active.item.points, point] }
    setPreview(active.item)
  }

  function endStroke(event, save) {
    const active = capture.current
    if (active?.id !== event.pointerId) return
    capture.current = null
    setPreview(null)
    if (save) append(active.item)
  }

  async function importBoard(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 1000000) throw new Error('Choose a whiteboard file under 1 MB.')
      const additions = importObjects(await file.text())
      const accepted = []
      let noteCount = notes.length
      for (const item of additions) {
        if (accepted.length + objects.length >= LIMIT) break
        if (item.kind === 'note' && noteCount >= 12) continue
        if (item.kind === 'note') noteCount++
        accepted.push(item)
      }
      if (!accepted.length) throw new Error('The file has no usable objects, or the board is full.')
      setTool(update, 'boardObjects', (previous) => [...(Array.isArray(previous) ? previous : []), ...accepted].slice(0, LIMIT))
      setNotice('Board items imported.')
    } catch (error) {
      setNotice(error instanceof SyntaxError ? 'Choose a valid whiteboard JSON file.' : error.message)
    }
  }

  let noteIndex = 0
  return <section className="tool-page" aria-label="Whiteboard">
    <div className="tool-toolbar">
      <div className="tool-actions" role="group" aria-label="Drawing colour">
        {INKS.map(([label, color]) => <button key={color} className="button secondary tool-ink" aria-pressed={ink === color} onClick={() => setInk(color)}><span style={{ backgroundColor: color }} aria-hidden="true" />{label}</button>)}
      </div>
      <button className="button secondary" disabled={!objects.length} onClick={() => setTool(update, 'boardObjects', (previous) => previous.slice(0, -1))}><Undo2 size={18} aria-hidden="true" /> Undo</button>
    </div>
    <svg className="tool-board" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`Drawing area with ${objects.length} items. Add a text note below using the keyboard.`}
      onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={(event) => endStroke(event, true)} onPointerCancel={(event) => endStroke(event, false)} onLostPointerCapture={(event) => endStroke(event, false)}>
      {[...objects, ...(preview ? [preview] : [])].map((item) => {
        if (item.kind === 'stroke') {
          const points = item.points.map(boardCoordinates)
          return points.length === 1
            ? <circle key={item.id} cx={points[0][0]} cy={points[0][1]} r="1.75" fill={item.ink} />
            : <polyline key={item.id} points={points.map((point) => point.join(',')).join(' ')} stroke={item.ink} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        }
        const [x, y] = noteOrigin(noteIndex++)
        return <g key={item.id}>
          <rect x={x} y={y} width="132" height="84" rx="4" fill="#f3e5bc" />
          <text fill="#272c26" fontSize="11">{noteLines(item.text).slice(0, 5).map((line, index) => <tspan key={index} x={x + 8} y={y + 17 + index * 13}>{line}</tspan>)}</text>
        </g>
      })}
    </svg>
    <form className="tool-toolbar tool-inline-fields" onSubmit={(event) => {
      event.preventDefault()
      if (!note.trim() || notes.length >= 12 || objects.length >= LIMIT) return
      append({ id: newId(), kind: 'note', text: note.trim() })
      setNote('')
      setNotice('Note added.')
    }}>
      <label className="tool-field tool-flex-field">Text note<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={86} /></label>
      <button className="button" disabled={!note.trim() || notes.length >= 12 || objects.length >= LIMIT}><Plus size={17} aria-hidden="true" /> Add note</button>
    </form>
    {notes.length > 0 && <details><summary>Read board notes</summary><ul>{notes.map((item) => <li key={item.id}>{item.text}</li>)}</ul></details>}
    <div className="tool-toolbar">
      <button className="button secondary" disabled={!objects.length} onClick={() => drawBoardPng(objects)}><Download size={17} aria-hidden="true" /> Save PNG</button>
      <button className="button secondary" disabled={!objects.length} onClick={() => download(JSON.stringify({ objects }, null, 2), 'whiteboard.json', 'application/json')}>Export board</button>
      <button className="button secondary" onClick={() => importInput.current?.click()}><Upload size={17} aria-hidden="true" /> Import board</button>
      <input ref={importInput} type="file" accept=".json,application/json" hidden onChange={importBoard} aria-label="Import whiteboard JSON" />
      {clearPending ? <>
        <button className="button secondary" onClick={() => { setTool(update, 'boardObjects', []); setClearPending(false); setNotice('Board cleared.') }}>Confirm clear</button>
        <button className="button secondary" onClick={() => setClearPending(false)}>Cancel</button>
      </> : <button className="button secondary" disabled={!objects.length} onClick={() => setClearPending(true)}>Clear board</button>}
    </div>
    <p className="tool-status" role="status">{notice || (objects.length >= LIMIT ? 'The board is full. Export it or undo an item to make space.' : '')}</p>
  </section>
}
