import { useEffect, useId, useRef, useState } from 'react'
import { ArrowDownToLine, BookOpen, ChevronRight, FileText, Folder, FolderOpen, FolderPlus, HardDrive, Mic, Move, Pencil, Search, Trash2, Upload } from 'lucide-react'
import { deviceTree, explorerData, explorerKey, folderTrail } from './explorer-data.mjs'
import { importReaderFiles, readerFileAccept, readerFormat, readerSource } from './reader-files.js'
import { download, filename, filesChanged, newId, removeRecord, setTool, updateRecord, useLocalRecords } from './tool-shared.js'
import './file-explorer.css'

const places = [
  { id: 'workspace', name: 'Workspace', icon: Folder },
  { id: 'draft', name: 'Writing drafts', icon: Pencil },
  { id: 'file', name: 'Imported files', icon: FileText },
  { id: 'recording', name: 'Recordings', icon: Mic },
]
const stores = { file: 'documents', recording: 'recordings' }
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const extension = name => name.includes('.') ? name.split('.').at(-1).toUpperCase() : ''
const sizeLabel = bytes => bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`
const audioExtension = blob => /audio\/(mp4|ogg|wav|mpeg)/.exec(blob.type)?.[1]?.replace('mpeg', 'mp3') ?? 'webm'
const byName = (a, b) => collator.compare(a.name, b.name)

function RowAction({ icon: Icon, label, onClick }) {
  return <button type="button" className="button explorer-icon-button" data-gesture title={label} aria-label={label} onClick={onClick}>
    <Icon size={17} aria-hidden="true" />
  </button>
}

function Recording({ blob }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const source = URL.createObjectURL(blob)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [blob])
  return url && <audio controls src={url} preload="metadata" />
}

function FileRow({ row, onOpen, onRead, onEdit, onDownload, children }) {
  const Icon = row.kind === 'recording' ? Mic : FileText
  return <article className="explorer-row">
    <div className="explorer-row-main">
      <div className="explorer-file-name"><Icon size={21} aria-hidden="true" />
        <div><strong>{row.name}</strong>
          <small>{row.format}{row.blob ? ' · ' + sizeLabel(row.blob.size) : ''}</small></div>
      </div>
      <span className="explorer-date">{Number.isFinite(row.date) ? dateFormat.format(row.date) : '—'}</span>
      <div className="explorer-row-actions">
        {row.kind === 'draft' && <button className="button" data-gesture type="button" data-voice-nav={'files-open:' + row.id}
          data-voice-label={'Open ' + row.name} onClick={() => onOpen(row.id)}>Open</button>}
        {row.kind === 'recording' ? <button className="button" data-gesture type="button" onClick={() => onEdit('play', row)}>Play</button>
          : <button className="button" data-gesture type="button" data-voice-nav={'files-' + (row.kind === 'draft' ? 'draft:' : 'read:') + row.id}
            data-voice-label={'Read ' + row.name} onClick={() => onRead(row.kind, row.id)}>Read</button>}
        <RowAction icon={ArrowDownToLine} label={'Download ' + row.name} onClick={() => onDownload(row)} />
        <RowAction icon={Pencil} label={'Rename ' + row.name} onClick={() => onEdit('rename', row)} />
        <RowAction icon={Move} label={'Move ' + row.name} onClick={() => onEdit('move', row)} />
        {row.kind !== 'draft' && <RowAction icon={Trash2} label={'Remove ' + row.name} onClick={() => onEdit('remove', row)} />}
      </div>
    </div>
    {children}
  </article>
}

function Breadcrumbs({ items, goTo }) {
  return <nav className="explorer-breadcrumbs" aria-label="Folder path">
    <ol>{items.map(({ id, name }, index) => <li key={id}>
      {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
      {index === items.length - 1 ? <span aria-current="page">{name}</span>
        : <button type="button" data-gesture onClick={() => goTo(id)}>{name}</button>}
    </li>)}</ol>
  </nav>
}

export default function Files({ state, update, openApp, selectDraft, explorerFolder }) {
  const { records: documents, storageError: documentError } = useLocalRecords('documents')
  const { records: recordings, storageError: recordingError } = useLocalRecords('recordings')
  const [place, setPlace] = useState('workspace')
  const [folderId, setFolderId] = useState(null)
  const [devicePath, setDevicePath] = useState(() => explorerFolder?.current ?? [])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('name')
  const [editor, setEditor] = useState(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const operation = useRef(false)
  const active = useRef(false)
  const documentInput = useRef(null)
  const deviceInput = useRef(null)
  const importId = useId()
  const deviceId = useId()
  const sortId = useId()
  const destinationId = useId()
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const { folders, places: placements } = explorerData(state.tools?.[explorerKey])
  const device = place === 'device'
  const currentDeviceFolder = devicePath.at(-1)
  const currentFolder = folders.find(folder => folder.id === folderId)
  const trail = folderTrail(folders, currentFolder?.id)
  const inWorkspace = place === 'workspace'
  const searchTerm = query.trim().toLocaleLowerCase()
  const matches = name => name.toLocaleLowerCase().includes(searchTerm)
  const rows = [
    ...state.drafts.map(draft => ({ ...draft, name: draft.title || 'Untitled draft', kind: 'draft', format: 'Draft', date: draft.updatedAt })),
    ...documents.map(file => ({ ...file, kind: 'file', format: file.format.toUpperCase(), date: file.createdAt })),
    ...recordings.map(recording => ({ ...recording, name: recording.title, kind: 'recording', format: 'Audio', date: recording.createdAt })),
  ].map(row => ({ ...row, key: `${row.kind}:${row.id}` }))
  const inFolder = row => inWorkspace && (placements[row.key] ?? null) === (currentFolder?.id ?? null)
  const compare = sort === 'date' ? (a, b) => (b.date ?? 0) - (a.date ?? 0) || byName(a, b) : byName
  const visibleRows = rows.filter(row => matches(row.name) && (inWorkspace ? searchTerm && !currentFolder || inFolder(row) : row.kind === place)).sort(compare)
  const visibleFolders = inWorkspace ? folders.filter(folder => folder.parentId === (currentFolder?.id ?? null) && matches(folder.name)).sort(byName) : []
  const canRemoveFolder = currentFolder && !folders.some(folder => folder.parentId === currentFolder.id) &&
    !Object.values(placements).includes(currentFolder.id)
  const pathItems = device
    ? devicePath.map((folder, index) => ({ id: index, name: folder.name }))
    : inWorkspace ? [{ id: null, name: 'Workspace' }, ...trail]
      : [{ id: null, name: place === 'device' ? 'Device folder' : places.find(item => item.id === place)?.name }]

  function navigate(nextPlace, nextFolder = null) {
    setPlace(nextPlace)
    setFolderId(nextFolder)
    setQuery('')
    setEditor(null)
    setNotice('')
  }

  function revealDevice(path) {
    if (explorerFolder) explorerFolder.current = path
    setDevicePath(path)
    navigate('device')
  }

  function openDraft(id) {
    selectDraft(id)
    openApp('write')
  }

  function read(type, id) {
    setTool(update, readerSource, { type, id })
    openApp('reader')
  }

  function saveExplorer(change) {
    update(previous => ({ ...previous, tools: {
      ...previous.tools, [explorerKey]: change(explorerData(previous.tools?.[explorerKey])),
    } }), true)
  }

  async function run(action) {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setNotice('')
    try {
      await action()
    } catch (error) {
      if (active.current) setNotice(error.message || 'The file operation could not be completed.')
    } finally {
      operation.current = false
      if (active.current) setBusy(false)
    }
  }

  function fileDownload(row) {
    if (row.kind === 'draft') download(row.body, `${filename(row.name, 'Draft')}.txt`)
    else download(row.blob, filename(row.kind === 'recording' ? `${row.name}.${audioExtension(row.blob)}` : row.name))
  }

  function editRow(action, row) {
    setEditor({ action, key: row.key, value: action === 'move' ? placements[row.key] || '' : row.name })
    setNotice('')
  }

  function setEditorValue(value) { setEditor(current => current && { ...current, value }) }

  function saveFolder(event) {
    event.preventDefault()
    void run(() => {
      const name = editor.value.trim()
      if (!name) throw new Error('Enter a folder name.')
      const existing = editor.action === 'rename-folder' ? currentFolder : null
      const parentId = existing ? existing.parentId : currentFolder?.id ?? null
      saveExplorer(data => {
        if (data.folders.some(folder => folder.id !== existing?.id && folder.parentId === parentId && collator.compare(folder.name, name) === 0)) {
          throw new Error('A folder with this name already exists here.')
        }
        const folders = existing ? data.folders.map(folder => folder.id === existing.id ? { ...folder, name } : folder)
          : [...data.folders, { id: newId(), name, parentId }]
        return { ...data, folders }
      })
      setEditor(null)
      setNotice(existing ? 'Folder renamed.' : 'Folder created.')
    })
  }

  async function saveName(row, value) {
    let name = value.trim()
    if (!name) throw new Error('Enter a file name.')
    if (row.kind === 'draft') {
      update(previous => ({ ...previous, drafts: previous.drafts.map(draft =>
        draft.id === row.id ? { ...draft, title: name, updatedAt: Date.now() } : draft) }), true)
    } else {
      if (row.kind === 'file') {
        if (!extension(name)) name += '.' + row.format.toLowerCase()
        if (readerFormat(name)?.toUpperCase() !== row.format) throw new Error('Keep the imported file’s original extension.')
      }
      await updateRecord(stores[row.kind], row.id, record => {
        if (!record) throw new Error('This file is no longer available.')
        return { ...record, [row.kind === 'recording' ? 'title' : 'name']: name }
      })
      filesChanged(stores[row.kind])
    }
  }

  function applyFileEdit(event, row) {
    event.preventDefault()
    void run(async () => {
      const { action, value } = editor
      if (action === 'rename') await saveName(row, value)
      if (action === 'move') {
        saveExplorer(data => {
          const places = { ...data.places }
          if (value) {
            if (!data.folders.some(folder => folder.id === value)) throw new Error('That folder is no longer available.')
            places[row.key] = value
          } else delete places[row.key]
          return { ...data, places }
        })
      }
      if (action === 'remove') {
        await removeRecord(stores[row.kind], row.id)
        filesChanged(stores[row.kind])
        if (placements[row.key]) {
          saveExplorer(data => {
            const places = { ...data.places }
            delete places[row.key]
            return { ...data, places }
          })
        }
      }
      setEditor(null)
      setNotice(action === 'remove'
        ? (row.kind === 'recording' ? 'Recording removed.' : 'Imported file removed.')
        : { rename: 'File renamed.', move: 'File moved.' }[action])
    })
  }

  function importFiles(event) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length) return
    void run(async () => {
      const records = await importReaderFiles(files)
      if (currentFolder) saveExplorer(data => ({
        ...data, places: { ...data.places, ...Object.fromEntries(records.map(file => ['file:' + file.id, currentFolder.id])) },
      }))
      setNotice(records.length === 1 ? 'File imported.' : `${records.length} files imported.`)
    })
  }

  function readDevice(file) {
    void run(async () => {
      const [{ id }] = await importReaderFiles([file])
      if (active.current) read('file', id)
    })
  }

  return <section className="tool-page file-explorer" aria-label="Files">
    <header className="explorer-header">
      <h1>Files</h1>
      <div className="actions">
        {inWorkspace && <button type="button" className="button" data-gesture onClick={() => setEditor({ action: 'new-folder', value: '' })}><FolderPlus size={18} aria-hidden="true" /> New folder</button>}
        <button type="button" className="button primary" data-gesture disabled={busy} onClick={() => documentInput.current?.click()}><Upload size={18} aria-hidden="true" /> Import files</button>
      </div>
      <label className="tool-sr" htmlFor={importId}>Choose documents to import</label>
      <input id={importId} ref={documentInput} type="file" accept={readerFileAccept} multiple hidden onChange={importFiles} />
      <label className="tool-sr" htmlFor={deviceId}>Choose a device folder</label>
      <input id={deviceId} ref={deviceInput} type="file" webkitdirectory="" multiple hidden onChange={event => {
        const root = deviceTree(Array.from(event.currentTarget.files ?? []))
        event.currentTarget.value = ''
        if (root) revealDevice([root])
      }} />
    </header>
    <div className="explorer-layout">
      <nav className="explorer-sidebar" aria-label="File locations">
        {places.map(({ id, name, icon: Icon }) => <button key={id} type="button" data-gesture aria-current={place === id ? 'page' : undefined} onClick={() => navigate(id)}>
          <Icon size={18} aria-hidden="true" />{name}
        </button>)}
        {devicePath.length > 0 && <button type="button" data-gesture aria-current={device ? 'page' : undefined} onClick={() => navigate('device')}>
          <HardDrive size={18} aria-hidden="true" />{devicePath[0].name}
        </button>}
        <button type="button" className="explorer-browse" data-gesture onClick={() => deviceInput.current?.click()}>
          <FolderOpen size={18} aria-hidden="true" />Browse device folder
        </button>
      </nav>
      <div className="explorer-content">
        <Breadcrumbs items={pathItems} goTo={id => device ? revealDevice(devicePath.slice(0, id + 1)) : navigate('workspace', id)} />
        <div className="explorer-toolbar">
          <label className="tool-search"><Search size={18} aria-hidden="true" /><span className="tool-sr">Search files</span>
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search files" />
          </label>
          <div className="explorer-sort">
            <label htmlFor={sortId}>Sort</label>
            <select id={sortId} value={sort} onChange={event => setSort(event.target.value)}>
              <option value="name">Name</option><option value="date">Newest</option>
            </select>
          </div>
        </div>
        {currentFolder && inWorkspace && <div className="actions">
          <button type="button" className="button" data-gesture onClick={() => setEditor({ action: 'rename-folder', value: currentFolder.name })}>Rename folder</button>
          {canRemoveFolder && <button type="button" className="button" data-gesture disabled={busy} onClick={() => void run(() => {
            saveExplorer(data => ({ ...data, folders: data.folders.filter(folder => folder.id !== currentFolder.id) }))
            navigate('workspace', currentFolder.parentId)
            setNotice('Empty folder removed.')
          })}>Remove empty folder</button>}
        </div>}
        {(editor?.action === 'new-folder' || editor?.action === 'rename-folder') && <form className="explorer-edit" onSubmit={saveFolder}>
          <label>Folder name<input value={editor.value} autoFocus required maxLength={100} onChange={event => setEditorValue(event.target.value)} /></label>
          <button className="button primary" data-gesture disabled={busy}>{editor.action === 'new-folder' ? 'Create folder' : 'Save folder name'}</button>
          <button className="button" type="button" data-gesture onClick={() => setEditor(null)}>Cancel</button>
        </form>}
        {!device && visibleFolders.length > 0 && <div className="explorer-folders">{visibleFolders.map(folder =>
          <button key={folder.id} className="button" type="button" data-gesture onClick={() => navigate('workspace', folder.id)}>
            <Folder size={24} aria-hidden="true" />{folder.name}
          </button>)}</div>}
        {device && currentDeviceFolder && <section aria-label="Device files" className="explorer-group">
          <p className="tool-muted">Browse this folder or copy a supported document into StillVoice’s Reader.</p>
          <div className="explorer-folders">{[...currentDeviceFolder.children.values()].filter(folder => matches(folder.name)).sort(byName).map(folder =>
            <button key={folder.name} className="button" type="button" data-gesture onClick={() => revealDevice([...devicePath, folder])}>
              <Folder size={24} aria-hidden="true" />{folder.name}
            </button>)}</div>
          {currentDeviceFolder.entries.filter(file => matches(file.name)).map(file => ({ name: file.name, date: file.lastModified, file })).sort(compare).map(({ file }) =>
            <article className="explorer-row" key={file.name}><div className="explorer-row-main">
              <div className="explorer-file-name"><FileText size={21} aria-hidden="true" /><div><strong>{file.name}</strong><small>{[extension(file.name), sizeLabel(file.size)].filter(Boolean).join(' · ')}</small></div></div>
              <span className="explorer-date">{dateFormat.format(file.lastModified)}</span>
              <div className="explorer-row-actions">
                {readerFormat(file.name) && <button type="button" className="button" data-gesture disabled={busy} aria-label={'Read ' + file.name}
                  onClick={() => readDevice(file)}><BookOpen size={16} aria-hidden="true" /> Read</button>}
                <RowAction icon={ArrowDownToLine} label={'Download ' + file.name} onClick={() => download(file, filename(file.name))} />
              </div>
            </div></article>)}
          {searchTerm && ![...currentDeviceFolder.children.keys(), ...currentDeviceFolder.entries.map(file => file.name)].some(matches)
            && <p className="tool-muted">No matching files or folders here.</p>}
        </section>}
        {!device && places.slice(1).filter(group => inWorkspace || place === group.id).map(group => {
          const entries = visibleRows.filter(row => row.kind === group.id)
          if (currentFolder && !entries.length) return null
          return <section className="explorer-group" key={group.id}>
            <h3>{group.name}</h3>
            {entries.map(row => <FileRow key={row.key} row={row} onOpen={openDraft} onRead={read} onEdit={editRow} onDownload={fileDownload}>
              {editor?.key === row.key && (editor.action === 'play' ? <div className="explorer-edit">
                <Recording blob={row.blob} /><button type="button" className="button" data-gesture onClick={() => setEditor(null)}>Close playback</button>
              </div> : <form className="explorer-edit" onSubmit={event => applyFileEdit(event, row)}>
                {editor.action === 'rename' && <label>File name<input autoFocus value={editor.value} required maxLength={120} onChange={event => setEditorValue(event.target.value)} /></label>}
                {editor.action === 'move' && <div className="explorer-field">
                  <label htmlFor={destinationId}>Destination folder</label>
                  <select id={destinationId} value={editor.value} onChange={event => setEditorValue(event.target.value)}>
                    <option value="">Workspace</option>{[...folders].sort(byName).map(folder => <option key={folder.id} value={folder.id}>{folderTrail(folders, folder.id).map(item => item.name).join(' / ')}</option>)}
                  </select>
                </div>}
                {editor.action === 'remove' && <p>Remove the local copy of {row.name}?</p>}
                <button className="button primary" data-gesture disabled={busy}>{ { rename: 'Save name', move: 'Move file', remove: 'Remove file' }[editor.action] }</button>
                <button className="button" type="button" data-gesture onClick={() => setEditor(null)}>Cancel</button>
              </form>)}
            </FileRow>)}
            {!entries.length && <p className="tool-muted">{searchTerm ? 'No matches.' : { draft: 'Drafts created in Write appear here.', file: 'Import a PDF, TXT or Markdown file to get started.', recording: 'Clips saved in Recorder appear here.' }[group.id]}</p>}
          </section>
        })}
        {inWorkspace && currentFolder && !visibleFolders.length && !visibleRows.length &&
          <p className="tool-muted">{searchTerm ? 'No matches in this folder.' : 'This folder is empty.'}</p>}
        <p className="tool-status" role="status">{notice || documentError || recordingError}</p>
      </div>
    </div>
  </section>
}
