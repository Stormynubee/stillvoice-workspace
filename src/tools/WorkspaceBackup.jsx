import { useId, useRef, useState } from 'react'
import { Download, FolderOpen } from 'lucide-react'
import { buildBackup, MAX_BACKUP_BYTES, readBackup } from '../core/backup.mjs'
import { activeRecovery, recoveryProfiles } from '../core/profile-scope.mjs'
import { restoreProfile } from './backup-storage.js'
import { download, filename, fileSnapshot } from './tool-shared.js'

export default function WorkspaceBackup({ state, subject, switchProfile }) {
  const input = useRef(null)
  const inputId = useId()
  const busyRef = useRef(false)
  const [includeRecordings, setIncludeRecordings] = useState(false)
  const [includeMemories, setIncludeMemories] = useState(false)
  const companionReady = typeof globalThis.stillvoiceDesktop?.companion === 'function'
  const [candidate, setCandidate] = useState(null)
  const [profiles, setProfiles] = useState(() => subject ? [] : recoveryProfiles())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function run(message, execute) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setNotice(message)
    try { await execute() }
    catch (error) { setNotice(error.message || 'The backup operation could not be completed.') }
    finally { busyRef.current = false; setBusy(false) }
  }

  function exportBackup() {
    return run('Preparing your backup…', async () => {
      const files = await fileSnapshot()
      let companion = null
      if (!subject && companionReady) {
        try { companion = await globalThis.stillvoiceDesktop.companion('export', { includeMemories }) }
        catch { companion = null }
        if (companion && localStorage.getItem('stillvoice.stuck.include') === '1') {
          try { companion = { ...companion, includeStuckCounts: true, stuckCounts: JSON.parse(localStorage.getItem('stillvoice.stuck.counts') || '{}') }; }
          catch { /* counts stay out of the backup */ }
        }
      }
      const backup = await buildBackup({ workspace: state, ...files }, {
        subjectId: subject?.id, includeRecordings, companion, includeCompanionMemories: includeMemories,
      })
      const name = subject ? filename(subject.name, 'Subject') : 'StillVoice'
      download(backup, name + '.stillvoice.json', 'application/json')
      setNotice('Backup downloaded.')
    })
  }

  function inspect(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setCandidate(null)
    void run('Checking the backup…', async () => {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Choose a backup up to 64 MB.')
      const backup = await readBackup(await file.text())
      setCandidate(backup)
      setNotice('Backup verified and ready to restore.')
    })
  }

  function restore() {
    const backup = candidate
    if (!backup) return
    void run('Restoring and verifying the local copy…', async () => {
      const profile = await restoreProfile(backup)
      if (backup.companion && globalThis.stillvoiceDesktop?.companion) {
        await globalThis.stillvoiceDesktop.companion('restore', backup.companion)
      }
      setProfiles(recoveryProfiles())
      setCandidate(null)
      setNotice(profile.label + ' is ready to open.')
    })
  }

  if (subject) return <div>
    <button className="button secondary" type="button" data-gesture disabled={busy} onClick={exportBackup}>
      <Download size={17} aria-hidden="true" /> Export subject backup
    </button>
    {notice && <p className="tool-status" role="status">{notice}</p>}
  </div>

  return <section id="workspace-backups" aria-label="Backup and recovery">
    <h2>Backup and recovery</h2>
    {activeRecovery && <p className="soft">Recovery profile · {activeRecovery.label}</p>}
    <label className="setting-row">Include saved recordings in backup<input type="checkbox" data-gesture checked={includeRecordings}
      onChange={event => setIncludeRecordings(event.target.checked)} disabled={busy} /></label>
    {companionReady && <label className="setting-row">Include companion memories<input type="checkbox" data-gesture checked={includeMemories}
      onChange={event => setIncludeMemories(event.target.checked)} disabled={busy} /></label>}
    <div className="actions">
      <button className="button" data-gesture disabled={busy} onClick={exportBackup}><Download size={17} aria-hidden="true" /> Export workspace backup</button>
      <button className="button" data-gesture disabled={busy} onClick={() => input.current?.click()}><FolderOpen size={17} aria-hidden="true" /> Choose backup</button>
      <label className="tool-sr" htmlFor={inputId}>StillVoice backup file</label>
      <input ref={input} id={inputId} type="file" accept=".json,application/json" hidden onChange={inspect} />
    </div>
    {candidate && <div className="proposal">
      <p><strong>{candidate.label}</strong> · {candidate.workspace.drafts.length} drafts · {candidate.documents.length} files · {candidate.recordings.length} recordings</p>
      {candidate.unavailable.length > 0 && <p className="soft">Some links in this backup point to items that were already unavailable.</p>}
      <button className="button primary" data-gesture disabled={busy} onClick={restore}>Restore as a separate profile</button>
      <button className="button" data-gesture disabled={busy} onClick={() => { setCandidate(null); setNotice('') }}>Cancel restore</button>
    </div>}
    {notice && <p className="soft" role="status">{notice}</p>}
    <div className="actions">
      {activeRecovery && <button className="button" data-gesture disabled={busy} onClick={() => switchProfile(null)}>Open original workspace</button>}
      {profiles.filter(profile => profile.id !== activeRecovery?.id).map(profile =>
        <button className="button" data-gesture key={profile.id} disabled={busy} onClick={() => switchProfile(profile.id)}>
          Open recovery profile · {profile.label}
        </button>)}
    </div>
  </section>
}
