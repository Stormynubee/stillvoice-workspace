import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Download, FilePlus2, FileText, FolderOpen, Search, Trash2 } from 'lucide-react'
import { download, filename, filesChanged, newId, removeRecord, setTool, storeRecord, useLocalRecords } from './tool-shared.js'
import ReaderSpeech from './ReaderSpeech.jsx'

const SOURCE = 'readerSource'
const MEBIBYTE = 1024 * 1024

export function Files({ state, update, openApp, selectDraft }) {
  const drafts = state.drafts ?? []
  const { records, storageError } = useLocalRecords('documents')
  const [query, setQuery] = useState('')
  const [removeId, setRemoveId] = useState('')
  const [notice, setNotice] = useState('')
  const matches = (name) => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())

  function read(type, id) {
    setTool(update, SOURCE, { type, id })
    openApp('reader')
  }

  async function remove(id) {
    try {
      await removeRecord('documents', id)
      filesChanged('documents')
      setRemoveId('')
      setNotice('Imported file removed.')
    } catch (error) {
      setNotice(error.message || 'The file could not be removed.')
    }
  }

  return (
    <section className="tool-page" aria-label="Files">
      <div className="tool-toolbar">
        <label className="tool-search"><Search size={18} aria-hidden="true" /><span className="tool-sr">Search files</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search files" /></label>
        <button className="button secondary" onClick={() => openApp('reader')}><FolderOpen size={17} aria-hidden="true" /> Import in Reader</button>
      </div>
      <div className="tool-section">
        <h3>Writing drafts</h3>
        {drafts.filter((draft) => matches(draft.title || 'Untitled draft')).map((draft) => (
          <article className="tool-row" key={draft.id}>
            <div className="tool-file-label"><FileText size={20} aria-hidden="true" /><strong>{draft.title || 'Untitled draft'}</strong></div>
            <div className="tool-actions">
              <button className="button secondary" onClick={() => { selectDraft(draft.id); openApp('write') }}>Open</button>
              <button className="button secondary" onClick={() => read('draft', draft.id)}>Read</button>
              <button className="button secondary tool-icon" aria-label={`Download ${draft.title || 'draft'}`} title="Download text" onClick={() => download(draft.body || '', `${filename(draft.title || 'Draft')}.txt`)}><Download size={18} aria-hidden="true" /></button>
            </div>
          </article>
        ))}
        {!drafts.some((draft) => matches(draft.title || 'Untitled draft')) && <p className="tool-muted">{query ? 'No matching drafts.' : 'Drafts you create in Write appear here.'}</p>}
      </div>
      <div className="tool-section">
        <h3>Imported files</h3>
        {records.filter((record) => matches(record.name)).map((record) => (
          <article className="tool-row" key={record.id}>
            <div className="tool-file-label"><BookOpen size={20} aria-hidden="true" /><div><strong>{record.name}</strong><small>{record.format.toUpperCase()} · {Math.max(1, Math.round(record.blob.size / 1024))} KB</small></div></div>
            <div className="tool-actions">
              <button className="button secondary" onClick={() => read('file', record.id)}>Read</button>
              <button className="button secondary tool-icon" aria-label={`Download ${record.name}`} title="Download original" onClick={() => download(record.blob, filename(record.name))}><Download size={18} aria-hidden="true" /></button>
              {removeId === record.id ? <>
                <button className="button secondary" onClick={() => remove(record.id)}>Remove file</button>
                <button className="button secondary" onClick={() => setRemoveId('')}>Cancel</button>
              </> : <button className="button secondary tool-icon" aria-label={`Remove ${record.name}`} title="Remove imported copy" onClick={() => setRemoveId(record.id)}><Trash2 size={18} aria-hidden="true" /></button>}
            </div>
          </article>
        ))}
        {!records.some((record) => matches(record.name)) && !storageError && <p className="tool-muted">{query ? 'No matching imported files.' : 'Open a text file, Markdown file, or PDF in Reader to keep a local copy.'}</p>}
      </div>
      <p className="tool-status" role="status">{storageError || notice}</p>
    </section>
  )
}

function PdfPage({ pdf, number, speech }) {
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
    <details className="tool-pdf-text"><summary>Page {number} text</summary><pre className="tool-readable">{pageText || 'No selectable text is available on this page.'}</pre></details>
  </>
}

function PdfReader({ blob, speech }) {
  const [pdf, setPdf] = useState(null)
  const [pageNumber, setPageNumber] = useState(1)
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
  if (error) return <p role="status" className="tool-status">{error}</p>
  if (!pdf) return <p role="status" className="tool-status">Opening PDF…</p>
  return <>
    <div className="tool-toolbar tool-pager">
      <button className="button secondary" disabled={pageNumber <= 1} onClick={() => setPageNumber((page) => page - 1)}><ArrowLeft size={17} aria-hidden="true" /> Previous</button>
      <span role="status">Page {pageNumber} of {pdf.numPages}</span>
      <button className="button secondary" disabled={pageNumber >= pdf.numPages} onClick={() => setPageNumber((page) => page + 1)}>Next <ArrowRight size={17} aria-hidden="true" /></button>
    </div>
    <PdfPage key={pageNumber} pdf={pdf} number={pageNumber} speech={speech} />
  </>
}

function LocalText({ blob, speech }) {
  const [text, setText] = useState(null)
  useEffect(() => {
    let active = true
    blob.text().then((result) => { if (active) setText(result) }).catch(() => { if (active) setText('This text file could not be read.') })
    return () => { active = false }
  }, [blob])
  return text === null ? <p role="status">Opening file…</p> : <><ReaderSpeech text={text} {...speech} /><pre className="tool-readable">{text || 'This file is empty.'}</pre></>
}

export function Reader({ state, update, speechActive, beforeReadBack }) {
  const speech = { speechActive, beforeReadBack }
  const { records, storageError } = useLocalRecords('documents')
  const [message, setMessage] = useState('')
  const [opening, setOpening] = useState(false)
  const inputId = useId()
  const input = useRef(null)
  const selection = state.tools?.[SOURCE]
  const record = selection?.type === 'file' ? records.find((item) => item.id === selection.id) : null
  const draft = selection?.type === 'draft' ? state.drafts?.find((item) => item.id === selection.id) : null
  const sourceKey = record ? `file:${record.id}` : draft ? `draft:${draft.id}` : ''

  async function openFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || opening) return
    const format = file.name.split('.').at(-1).toLowerCase()
    if (!['txt', 'md', 'markdown', 'pdf'].includes(format) || file.size > MEBIBYTE * (format === 'pdf' ? 20 : 2)) {
      setMessage('Choose a TXT or Markdown file up to 2 MB, or a PDF up to 20 MB.')
      return
    }
    const id = newId()
    setOpening(true)
    setMessage('Saving a local copy…')
    try {
      await storeRecord('documents', { id, name: file.name, format, blob: file, createdAt: Date.now() })
      setTool(update, SOURCE, { type: 'file', id })
      filesChanged('documents')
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
        <input id={inputId} ref={input} type="file" hidden accept=".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf" onChange={openFile} />
        {((state.drafts?.length ?? 0) > 0 || records.length > 0) && <label className="tool-field tool-flex-field">Read from workspace
          <select value={sourceKey} onChange={(event) => {
            const [type, id] = event.target.value.split(':')
            setTool(update, SOURCE, id ? { type, id } : null)
          }}>
            <option value="">Choose a document</option>
            {state.drafts?.length > 0 && <optgroup label="Writing drafts">{state.drafts.map((item) => <option key={item.id} value={`draft:${item.id}`}>{item.title || 'Untitled draft'}</option>)}</optgroup>}
            {records.length > 0 && <optgroup label="Imported files">{records.map((item) => <option key={item.id} value={`file:${item.id}`}>{item.name}</option>)}</optgroup>}
          </select>
        </label>}
      </div>
      <p className="tool-status" role="status">{message || storageError}</p>
      {draft && <div className="tool-section" key={draft.id}><h3>{draft.title || 'Untitled draft'}</h3><ReaderSpeech text={draft.body} {...speech} /><pre className="tool-readable">{draft.body || 'This draft is empty.'}</pre></div>}
      {record && <div className="tool-section"><h3>{record.name}</h3>{record.format === 'pdf' ? <PdfReader key={record.id} blob={record.blob} speech={speech} /> : <LocalText key={record.id} blob={record.blob} speech={speech} />}</div>}
      {!record && !draft && !opening && <div className="tool-empty"><BookOpen size={28} aria-hidden="true" /><p>Open a local PDF, TXT or Markdown file.</p></div>}
    </section>
  )
}
