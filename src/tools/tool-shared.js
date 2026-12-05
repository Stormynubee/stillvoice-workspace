import { useCallback, useEffect, useRef, useState } from 'react'

let databasePromise

function database() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error('Local file storage is unavailable in this browser.'))
        return
      }
      const request = indexedDB.open('stillvoice-local-files', 2)
      request.onupgradeneeded = () => {
        for (const name of ['documents', 'recordings', 'wallpapers']) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id' })
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          databasePromise = undefined
        }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Another workspace window is using local file storage.'))
    }).catch((error) => {
      databasePromise = undefined
      throw error
    })
  }
  return databasePromise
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
