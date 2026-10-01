import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { citationOf } from '../core/citation.mjs'

export default function CitationLink({ citation, openSource }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const source = citationOf(citation)
  if (!source || !openSource) return null

  async function open() {
    setBusy(true)
    setMessage('')
    try { if (!await openSource(source)) setMessage('The original source is unavailable.') }
    catch (error) { setMessage(error.message || 'The source could not be opened.') }
    finally { setBusy(false) }
  }

  return <div className="citation-link">
    <button className="button secondary" type="button" data-voice-nav={JSON.stringify(['source', source.type, source.id, source.page, source.revision])}
      data-gesture disabled={busy} onClick={open}>
      Open source <ArrowUpRight size={16} aria-hidden="true" />
    </button>
    <small>{source.title}{source.page ? ' · Page ' + source.page : ''}</small>
    {message && <p role="status">{message}</p>}
  </div>
}
