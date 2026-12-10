import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, FilePlus2 } from 'lucide-react'
import { setTool, useLocalRecords } from './tool-shared.js'
import { importReaderFiles, readerFileAccept, readerSource } from './reader-files.js'
import ReaderSpeech from './ReaderSpeech.jsx'
import { emitStuck } from '../companion/stuck/events.mjs'
import ReadingPassage from './ReadingPassage.jsx'

function PdfPage({ pdf, number, speech, citation, savePassage }) {
  const canvas = useRef(null)
  const [pageText, setPageText] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let renderTask
    let alive = true
    setPageText('')
    setError('')
    async function renderPage() {
      try {
        const page = await pdf.getPage(number)
        if (!alive || !canvas.current) return
        const pageSize = page.getViewport({ scale: 1 })
        const longestEdge = Math.max(pageSize.width, pageSize.height)
        if (!Number.isFinite(longestEdge) || longestEdge <= 0) throw new Error('The page has an invalid size.')
        const viewport = page.getViewport({ scale: Math.min(1.4, 1800 / longestEdge) })
        const element = canvas.current
        element.width = viewport.width
        element.height = viewport.height
        renderTask = page.render({ canvas: element, viewport })
        const [content] = await Promise.all([page.getTextContent(), renderTask.promise])
        if (alive) setPageText(content.items.map((item) => item.str ? `${item.str}${item.hasEOL ? '\n' : ' '}` : '').join('').trim())
      } catch (exception) {
        if (alive) setError(exception.message || 'This page could not be displayed.')
      }
    }
    renderPage()
    return () => {
      alive = false
      renderTask?.cancel()
    }
  }, [pdf, number])
  return <>
    <canvas ref={canvas} className="tool-pdf" aria-hidden="true" />
    {error && <p role="status" className="tool-status">{error}</p>}
    <ReaderSpeech text={pageText} label="Read page aloud" {...speech} />
    <details className="tool-pdf-text"><summary>Page {number} text</summary>
      <ReadingPassage text={pageText} empty="No selectable text is available on this page."
        citation={{ ...citation, page: number }} savePassage={savePassage} />
    </details>
  </>
}

function PdfReader({ blob, speech, savedPage, changePage, citation, savePassage }) {
  const [pdf, setPdf] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let loadingTask
    async function openPdf() {
      try {
        const [pdfjs, worker, data] = await Promise.all([
          import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'), blob.arrayBuffer(),
        ])
        if (!active) return
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false, enableXfa: false, maxImageSize: 20_000_000 })
        const loaded = await loadingTask.promise
        if (active) setPdf(loaded)
      } catch {
        if (active) setError('This PDF could not be read. Try an unencrypted PDF or a text copy.')
      }
    }
    openPdf()
    return () => {
      active = false
      loadingTask?.destroy().catch(() => {})
    }
  }, [blob])
  const pageNumber = pdf && Number.isSafeInteger(savedPage) ? Math.max(1, Math.min(savedPage, pdf.numPages)) : 1
  useEffect(() => {
    if (pdf) emitStuck('reader', 'reader', String(pageNumber))
  }, [pdf, pageNumber])
  if (error) return <p role="status" className="tool-status">{error}</p>
  if (!pdf) return <p role="status" className="tool-status">Opening PDF…</p>
  return <>
    <div className="tool-toolbar tool-pager">
      <button type="button" data-voice-nav={'reader-previous:' + pageNumber} data-reader-page="previous"
        className="button secondary" data-gesture disabled={pageNumber <= 1} onClick={() => changePage(pageNumber - 1)}><ArrowLeft size={17} aria-hidden="true" /> Previous</button>
      <span role="status">Page {pageNumber} of {pdf.numPages}</span>
      <button type="button" data-voice-nav={'reader-next:' + pageNumber} data-reader-page="next"
        className="button secondary" data-gesture disabled={pageNumber >= pdf.numPages} onClick={() => changePage(pageNumber + 1)}>Next <ArrowRight size={17} aria-hidden="true" /></button>
    </div>
    <PdfPage key={pageNumber} pdf={pdf} number={pageNumber} speech={speech} citation={citation} savePassage={savePassage} />
  </>
}

function LocalText({ blob, speech, citation, savePassage }) {
  const [text, setText] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    blob.text().then((result) => { if (active) setText(result) }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [blob])
  if (failed) return <p role="status">This text file could not be read.</p>
  return text === null ? <p role="status">Opening file…</p> : <>
    <ReaderSpeech text={text} {...speech} />
    <ReadingPassage text={text} empty="This file is empty." citation={citation} savePassage={savePassage} />
  </>
}

export function Reader({ state, update, speechActive, beforeReadBack, saveToJournal, savePassage }) {
  const speech = { speechActive, beforeReadBack }
  const { records, storageError } = useLocalRecords('documents')
  const [message, setMessage] = useState('')
  const [opening, setOpening] = useState(false)
  const inputId = useId()
  const input = useRef(null)
  const selection = state.tools?.[readerSource]
  const record = selection?.type === 'file' ? records.find((item) => item.id === selection.id) : null
  const draft = selection?.type === 'draft' ? state.drafts?.find((item) => item.id === selection.id) : null
  const sourceKey = record ? `file:${record.id}` : draft ? `draft:${draft.id}` : ''
  const fileCitation = record && { type: 'file', id: record.id, title: record.name }

  async function saveReading() {
    if (!record || !saveToJournal) return
    const bookmark = record.format === 'pdf' ? { page: selection.page ?? 1 } : null
    try {
      await saveToJournal({ kind: 'file', targetId: record.id, title: record.name, bookmark })
      setMessage('Reading saved in Journal.')
    } catch (error) {
      setMessage(error.message || 'The reading could not be saved in Journal.')
    }
  }

  async function openFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || opening) return
    setOpening(true)
    setMessage('Saving a local copy…')
    try {
      const [{ id }] = await importReaderFiles([file])
      setTool(update, readerSource, { type: 'file', id })
      setMessage('')
    } catch (error) {
      setMessage(error.message || 'The file could not be saved on this device.')
    } finally {
      setOpening(false)
    }
  }

  return (
    <section className="tool-page" aria-label="Reader">
      <div className="tool-toolbar">
        <button className="button" onClick={() => input.current?.click()} disabled={opening}><FilePlus2 size={18} aria-hidden="true" /> Open file</button>
        <label htmlFor={inputId} className="tool-sr">Choose a local text, Markdown or PDF file</label>
        <input id={inputId} ref={input} type="file" hidden accept={readerFileAccept} onChange={openFile} />
        {((state.drafts?.length ?? 0) > 0 || records.length > 0) && <label className="tool-field tool-flex-field">Read from workspace
          <select value={sourceKey} onChange={(event) => {
            const [type, id] = event.target.value.split(':')
            setTool(update, readerSource, id ? { type, id } : null)
          }}>
            <option value="">Choose a document</option>
            {state.drafts?.length > 0 && <optgroup label="Writing drafts">{state.drafts.map((item) => <option key={item.id} value={`draft:${item.id}`}>{item.title || 'Untitled draft'}</option>)}</optgroup>}
            {records.length > 0 && <optgroup label="Imported files">{records.map((item) => <option key={item.id} value={`file:${item.id}`}>{item.name}</option>)}</optgroup>}
          </select>
        </label>}
        {record && saveToJournal && <button className="button secondary" data-gesture onClick={saveReading}>Save reading to Journal</button>}
      </div>
      <p className="tool-status" role="status">{storageError || message || selection?.notice}</p>
      {draft && <div className="tool-section" key={draft.id}><h3>{draft.title || 'Untitled draft'}</h3><ReaderSpeech text={draft.body} {...speech} />
        <ReadingPassage key={draft.revision} text={draft.body} empty="This draft is empty."
          citation={{ type: 'draft', id: draft.id, revision: draft.revision, title: draft.title || 'Untitled draft' }} savePassage={savePassage} />
      </div>}
      {record && <div className="tool-section"><h3>{record.name}</h3>{record.format === 'pdf' ? <PdfReader key={record.id} blob={record.blob} speech={speech}
        citation={fileCitation} savePassage={savePassage}
        savedPage={selection.page} changePage={page => setTool(update, readerSource, current => current?.id === record.id && current.type === 'file' ? { ...current, page } : current)} />
        : <LocalText key={record.id} blob={record.blob} speech={speech} citation={fileCitation} savePassage={savePassage} />}</div>}
      {!record && !draft && !opening && <div className="tool-empty"><BookOpen size={28} aria-hidden="true" /><p>Open a local PDF, TXT or Markdown file.</p></div>}
    </section>
  )
}
