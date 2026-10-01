import { useEffect, useId, useRef, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { MAX_PASSAGE_LENGTH, passageIn } from '../core/citation.mjs'

export default function ReadingPassage({ text, empty, citation, savePassage }) {
  const display = useRef(null)
  const selected = useRef('')
  const excerptField = useRef(null)
  const formId = useId()
  const [kind, setKind] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [title, setTitle] = useState('')
  const [annotation, setAnnotation] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const enabled = Boolean(citation && savePassage && text.trim())

  useEffect(() => {
    if (!enabled) return
    function remember() {
      const selection = document.getSelection()
      if (!selection || selection.isCollapsed) return
      const inside = display.current?.contains(selection.anchorNode) && display.current.contains(selection.focusNode)
      selected.current = inside ? selection.toString().trim() : ''
    }
    document.addEventListener('selectionchange', remember)
    return () => document.removeEventListener('selectionchange', remember)
  }, [enabled])
  useEffect(() => { if (kind) excerptField.current?.focus() }, [kind])

  function review() {
    const passage = selected.current
    setExcerpt(passage.length <= MAX_PASSAGE_LENGTH && passageIn(text, passage) ? passage : '')
    setNotice(passage.length > MAX_PASSAGE_LENGTH ? 'Select a shorter passage, up to 1,500 characters.' : '')
    setKind('note')
  }

  async function save(event) {
    event.preventDefault()
    if (!passageIn(text, excerpt)) {
      setNotice('Use an excerpt from the displayed text.')
      return
    }
    setSaving(true)
    try {
      await savePassage({ kind, citation, excerpt, title, annotation })
    } catch (error) {
      setNotice(error.message || 'The passage could not be saved.')
      setSaving(false)
    }
  }

  return <>
    <pre ref={display} className="tool-readable">{text || empty}</pre>
    {enabled && (kind ? <form className="tool-card tool-section passage-review" onSubmit={save}>
      <label className="tool-field"><span id={formId + '-kind'}>Save as</span>
        <select aria-labelledby={formId + '-kind'} value={kind} onChange={event => { setKind(event.target.value); setTitle('') }}>
        <option value="note">Note</option><option value="card">Flashcard</option>
      </select></label>
      <label className="tool-field"><span id={formId + '-excerpt'}>Excerpt</span>
        <textarea aria-labelledby={formId + '-excerpt'} ref={excerptField} rows={3} maxLength={MAX_PASSAGE_LENGTH} required
        value={excerpt} onChange={event => setExcerpt(event.target.value)} /></label>
      <label className="tool-field"><span id={formId + '-title'}>{kind === 'note' ? 'Note title' : 'Flashcard question'}</span>
        <input aria-labelledby={formId + '-title'} required maxLength={kind === 'note' ? 100 : 500}
        value={title} onChange={event => setTitle(event.target.value)} /></label>
      {kind === 'note' && <label className="tool-field"><span id={formId + '-annotation'}>Your note</span>
        <textarea aria-labelledby={formId + '-annotation'} rows={2} maxLength={4000}
        value={annotation} onChange={event => setAnnotation(event.target.value)} /></label>}
      <div className="tool-toolbar">
        <button className="button primary" data-gesture disabled={saving || !title.trim() || !excerpt.trim()}>Save {kind === 'note' ? 'note' : 'flashcard'}</button>
        <button type="button" className="button secondary" data-gesture disabled={saving} onClick={() => { setKind(''); setTitle(''); setAnnotation(''); setNotice('') }}>Cancel</button>
      </div>
      {notice && <p className="tool-status" role="status">{notice}</p>}
    </form> : <button className="button secondary" data-gesture type="button" onClick={review}>
      <BookOpen size={17} aria-hidden="true" /> Save a passage
    </button>)}
  </>
}
