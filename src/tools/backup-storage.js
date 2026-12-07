import { backupDigest, unavailableReferences } from '../core/backup.mjs'
import { isRecoveryId, recoveryMarker, recoveryProfile, workspaceKey } from '../core/profile-scope.mjs'
import { fileSnapshot, openFilesDatabase } from './tool-shared.js'

const collections = ['documents', 'recordings', 'wallpapers']

function writeProfile(db, backup) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...collections, 'journal'], 'readwrite')
    try {
      for (const key of collections) {
        const records = tx.objectStore(key)
        records.clear()
        for (const record of backup[key]) records.add(record)
      }
      tx.objectStore('journal').put(backup.journal)
    } catch (error) {
      tx.abort()
      reject(error)
    }
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error || new Error('The recovery profile could not save its files.'))
  })
}

async function verifyFiles(stored, backup) {
  if (JSON.stringify(stored.journal) !== JSON.stringify(backup.journal)) throw new Error('The restored Journal could not be verified.')
  for (const key of collections) {
    const byId = new Map(stored[key].map(record => [record.id, record]))
    if (byId.size !== backup[key].length) throw new Error('A restored file is missing.')
    for (const expected of backup[key]) {
      const actual = byId.get(expected.id)
      if (!actual || actual.blob.size !== expected.blob.size || actual.blob.type !== expected.blob.type ||
          await backupDigest(await actual.blob.arrayBuffer()) !== expected.sha256) {
        throw new Error('A restored file could not be verified.')
      }
    }
  }
}

export async function restoreProfile(backup) {
  if (!isRecoveryId(backup?.id)) throw new Error('Choose a verified StillVoice backup.')
  if (!navigator.locks?.request) throw new Error('Open the StillVoice desktop app or a supported browser to restore a backup.')
  return navigator.locks.request('stillvoice-recovery-' + backup.id, async () => {
    const existing = recoveryProfile(backup.id)
    if (existing) return existing

    const target = await openFilesDatabase(backup.id)
    try { await writeProfile(target, backup) }
    finally { target.close() }

    const reopened = await openFilesDatabase(backup.id)
    let stored
    try {
      stored = await fileSnapshot(reopened)
      await verifyFiles(stored, backup)
    }
    finally { reopened.close() }

    const key = workspaceKey(backup.id)
    const prepared = JSON.stringify(backup.workspace)
    localStorage.setItem(key, prepared)
    const verified = localStorage.getItem(key)
    if (verified !== prepared || !Array.isArray(JSON.parse(verified).drafts)) throw new Error('The restored drafts could not be verified.')
    const missing = unavailableReferences(JSON.parse(verified), stored.journal, stored.documents)
    if (JSON.stringify(missing) !== JSON.stringify(backup.unavailable)) throw new Error('The restored links could not be verified.')

    const receipt = { id: backup.id, label: backup.label, completedAt: Date.now() }
    localStorage.setItem(recoveryMarker(backup.id), JSON.stringify(receipt))
    return receipt
  })
}
