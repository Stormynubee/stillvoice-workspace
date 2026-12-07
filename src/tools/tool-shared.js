import { useCallback, useEffect, useRef, useState } from 'react'
import { activeRecovery, recordsDatabase } from '../core/profile-scope.mjs'

let databasePromise

export function openFilesDatabase(profileId, invalidate = () => {}) {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Local file storage is unavailable in this browser.'))
      return
    }
    const request = indexedDB.open(recordsDatabase(profileId), 3)
    request.onupgradeneeded = () => {
      for (const name of ['documents', 'recordings', 'wallpapers', 'journal']) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        invalidate()
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Another workspace window is using local file storage.'))
  })
}

function database() {
  if (!databasePromise) {
    databasePromise = openFilesDatabase(activeRecovery?.id, () => { databasePromise = undefined }).catch((error) => {
      databasePromise = undefined
      throw error
    })
  }
  return databasePromise
}

export async function fileSnapshot(provided) {
  const db = provided ?? await database()
  return new Promise((resolve, reject) => {
    const keys = ['documents', 'recordings', 'wallpapers', 'journal']
    const tx = db.transaction(keys, 'readonly')
    const requests = keys.map(key => {
      const store = tx.objectStore(key)
      return key === 'journal' ? store.get('journal') : store.getAll()
    })
    tx.oncomplete = () => resolve(Object.fromEntries(keys.map((key, index) => [key, requests[index].result])))
    tx.onabort = () => reject(tx.error || new Error('Could not read the local workspace files.'))
  })
}

async function storageAction(storeName, mode, operate) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode)
    const request = operate(transaction.objectStore(storeName))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error || request.error || new Error('Local file storage did not complete the operation.'))
  })
}

export const listRecords = (store) => storageAction(store, 'readonly', (items) => items.getAll())
export const findRecord = (store, id) => storageAction(store, 'readonly', (items) => items.get(id))
export const storeRecord = (store, record) => storageAction(store, 'readwrite', (items) => items.put(record))
export const removeRecord = (store, id) => storageAction(store, 'readwrite', (items) => items.delete(id))

export function addRecords(store, records) {
  if (!records.length) return Promise.resolve()
  return storageAction(store, 'readwrite', items => {
    let last
    for (const record of records) last = items.add(record)
    return last
  })
}

export async function updateRecord(storeName, id, update) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite')
    const store = transaction.objectStore(storeName)
    const read = store.get(id)
    let result
    let failure
    read.onsuccess = () => {
      try {
        result = update(read.result)
        if (result !== read.result) store.put(result)
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(failure || transaction.error || new Error('Local storage could not save the change.'))
  })
}

export function useLocalRecords(store) {
  const [records, setRecords] = useState([])
  const [storageError, setStorageError] = useState('')
  const latest = useRef(0)
  const refresh = useCallback(async () => {
    const revision = ++latest.current
    try {
      const items = await listRecords(store)
      if (revision !== latest.current) return
      setRecords(items.sort((a, b) => b.createdAt - a.createdAt))
      setStorageError('')
    } catch (error) {
      if (revision === latest.current) setStorageError(error.message || 'Could not open local files.')
    }
  }, [store])
  useEffect(() => {
    refresh()
    const onUpdate = (event) => { if (event.detail === store) refresh() }
    window.addEventListener('stillvoice:files-changed', onUpdate)
    return () => {
      ++latest.current
      window.removeEventListener('stillvoice:files-changed', onUpdate)
    }
  }, [refresh, store])
  return { records, storageError }
}

export function filesChanged(store) {
  window.dispatchEvent(new CustomEvent('stillvoice:files-changed', { detail: store }))
}

export function setTool(update, key, next) {
  update((previous) => ({
    ...previous,
    tools: { ...previous?.tools, [key]: typeof next === 'function' ? next(previous?.tools?.[key]) : next },
  }))
}

export function newId() {
  return globalThis.crypto.randomUUID()
}

export function filename(value, fallback = 'StillVoice') {
  const name = value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim().replace(/[. ]+$/, '')
  return name.slice(0, 96) || fallback
}

export function download(data, name, mime = 'text/plain') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function localDate() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}
