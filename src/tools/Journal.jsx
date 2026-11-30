import { useId, useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, Clock3, FileText, FolderOpen, Layers, Plus, Search, X } from 'lucide-react'
import { journalCatalog, journalEntryId, searchJournal } from '../core/journal.mjs'
import { newId, useLocalRecords } from './tool-shared.js'
import WorkspaceBackup from './WorkspaceBackup.jsx'
import './journal.css'

const labels = { draft: 'Draft', file: 'Reading', lab: 'Lab entry', assignment: 'Assignment', focus: 'Focus session', card: 'Flashcard' }
const icons = { draft: FileText, file: BookOpen, lab: FileText, assignment: FileText, focus: Clock3, card: Layers }
const tools = [
  ['write', 'Write'], ['reader', 'Reader'], ['assignments', 'Assignments'],
  ['files', 'Files'], ['lab', 'Lab Notebook'], ['flashcards', 'Flashcards'], ['terminal', 'Terminal'],
]

export default function Journal({ state, journal, onResumeEntry, onOpenSubjectTool }) {
  const { data, error, dispatch } = journal
  const { records, storageError } = useLocalRecords('documents')
  const [name, setName] = useState('')
  const [rename, setRename] = useState('')
  const [reference, setReference] = useState('')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const linkLabel = useId()
  const catalog = useMemo(() => journalCatalog(state, records), [state, records])
  const subject = data?.subjects.find(item => item.id === data.activeSubjectId)
  const entries = data ? searchJournal(data, catalog, { subjectId: subject?.id }) : []
  const visible = data && (query || kind) ? searchJournal(data, catalog, { subjectId: subject?.id, kind, query }) : entries
  const resume = entries.find(entry => entry.available && entry.kind !== 'focus')

  async function change(action, message = '') {
    setBusy(true)
    try {
      await dispatch(action)
      setNotice(message)
      return true
    } catch (failure) {
      setNotice(failure.message || 'The Journal change could not be saved.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function link(event) {
    event.preventDefault()
    const item = subject && catalog.get(reference)
    if (!item) return
    const previous = entries.find(entry => entry.id === journalEntryId({ ...item, subjectId: subject.id }))
    const reading = state.tools?.readerSource
    const bookmark = item.kind === 'file'
      ? (reading?.type === 'file' && reading.id === item.targetId && reading.page ? { page: reading.page } : previous?.bookmark)
      : item.bookmark
    if (await change({ type: 'save-entry', entry: { ...item, subjectId: subject.id, bookmark } }, 'Work linked to ' + subject.name + '.')) {
      setReference('')
    }
  }

  async function navigate(activate) {
    setBusy(true)
    try {
      if (await activate() === false) setNotice('This item is unavailable. Its Journal link can still be removed.')
    } catch (failure) {
      setNotice(failure.message || 'The linked item could not be opened.')
    } finally {
      setBusy(false)
    }
  }

  const open = entry => navigate(() => onResumeEntry(entry))

  return <section className="tool-page journal-page" aria-label="Journal">
    <div className="journal-heading">
      <div><h1>Journal</h1><p>Saved drafts, readings, and study activity.</p></div>
      {resume && <button type="button" data-voice-nav={'journal-resume:' + resume.id} className="button primary" data-gesture disabled={busy} onClick={() => void open(resume)}>
        Resume {subject ? subject.name : 'latest work'} <ArrowUpRight size={18} aria-hidden="true" />
      </button>}
    </div>
    <div className="journal-layout">
      <aside className="journal-subject" aria-label="Subjects">
        <label className="tool-field">Subject
          <select value={subject?.id ?? ''} disabled={!data || busy} onChange={event => {
            const id = event.target.value || null
            setReference('')
            setRename('')
            void change({ type: 'select-subject', id })
          }}>
            <option value="">All subjects</option>
            {data?.subjects.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <form className="journal-form" onSubmit={async event => {
          event.preventDefault()
          if (await change({ type: 'create-subject', subject: { id: newId(), name } }, 'Subject created.')) setName('')
        }}>
          <label className="tool-field">New subject<input value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
          <button className="button" data-gesture disabled={!name.trim() || !data || busy}><Plus size={17} aria-hidden="true" /> Add subject</button>
        </form>
        {subject && <details key={subject.id}>
          <summary>Rename subject</summary>
          <form className="journal-form" onSubmit={async event => {
            event.preventDefault()
            if (await change({ type: 'rename-subject', id: subject.id, name: rename }, 'Subject renamed.')) setRename('')
          }}>
            <label className="tool-field">New subject name<input value={rename} maxLength={80} onChange={event => setRename(event.target.value)} /></label>
            <button className="button" data-gesture disabled={!rename.trim() || busy}>Save name</button>
          </form>
        </details>}
        {subject && <nav className="journal-tools" aria-label="Subject tools">
          {tools.map(([id, label]) => <button type="button" data-voice-nav={'journal-tool:' + id} key={id} className="button" data-gesture disabled={busy}
            onClick={() => void navigate(() => onOpenSubjectTool(id, entries))}>{label}<ArrowUpRight size={16} aria-hidden="true" /></button>)}
        </nav>}
        {subject && <WorkspaceBackup key={subject.id} state={state} subject={subject} />}
      </aside>
      <div className="journal-content">
        {subject && <form className="journal-link" onSubmit={link}>
          <label className="tool-field"><span id={linkLabel}><FolderOpen size={16} aria-hidden="true" /> Link existing work</span>
            <select aria-labelledby={linkLabel} value={reference} onChange={event => setReference(event.target.value)}>
              <option value="">Choose an item</option>
              {[...catalog].map(([id, item]) => <option key={id} value={id}>{labels[item.kind]} · {item.title}</option>)}
            </select>
          </label>
          <button className="button" data-gesture disabled={!reference || busy}>Link work</button>
        </form>}
        <div className="journal-filters">
          <label className="tool-field tool-search"><Search size={17} aria-hidden="true" /><span className="tool-sr">Search Journal</span>
            <input value={query} type="search" maxLength={160} placeholder="Search Journal" onChange={event => setQuery(event.target.value)} />
          </label>
          <label className="tool-field"><span className="tool-sr">Filter by type</span>
            <select value={kind} onChange={event => setKind(event.target.value)}>
              <option value="">All types</option>
              {Object.entries(labels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
        <p className="tool-status" role="status">{error || storageError || notice || (!data ? 'Opening Journal…' : '')}</p>
        {data && !visible.length && <p className="journal-empty">
          {query || kind ? 'No matching work.' : subject ? 'Link a draft or reading to get started.' : 'Add a subject to organize your work.'}
        </p>}
        <ul className="journal-list">
          {visible.map(entry => {
            const Icon = icons[entry.kind]
            const subjectName = data.subjects.find(item => item.id === entry.subjectId)?.name
            const kindDetail = entry.bookmark?.page ? 'Page ' + entry.bookmark.page : entry.detail
            return <li key={entry.id} className="journal-entry">
              <Icon size={20} aria-hidden="true" />
              <div>
                <strong>{entry.title}</strong>
                <small>{[labels[entry.kind], !subject && subjectName, kindDetail, entry.at ? new Date(entry.at).toLocaleDateString() : ''].filter(Boolean).join(' · ')}</small>
                {!entry.available && <small>Source unavailable</small>}
              </div>
              {entry.kind !== 'focus' && <button type="button" data-voice-nav={'journal-entry:' + entry.id} className="button" data-gesture disabled={busy || !entry.available}
                aria-label={'Open ' + entry.title} onClick={() => void open(entry)}>Open <ArrowUpRight size={15} aria-hidden="true" /></button>}
              <button className="button tool-icon" data-gesture disabled={busy} aria-label={'Remove link to ' + entry.title}
                title="Remove Journal link" onClick={() => void change({ type: 'remove-entry', id: entry.id }, 'Link removed from the Journal.')}>
                <X size={17} aria-hidden="true" />
              </button>
            </li>
          })}
        </ul>
      </div>
    </div>
  </section>
}
