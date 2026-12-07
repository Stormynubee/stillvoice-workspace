import { useCallback, useEffect, useState } from 'react'
import { journalReducer, normalizeJournal } from '../core/journal.mjs'
import { findRecord, updateRecord } from './tool-shared.js'

function readJournal(record) {
  if (record && record.schema !== 1) throw new Error('This Journal was saved by a different StillVoice version.')
  return normalizeJournal(record)
}

export function useJournal() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const refresh = async () => {
      try {
        const journal = readJournal(await findRecord('journal', 'journal'))
        if (active) {
          setData(journal)
          setError('')
        }
      } catch (failure) {
        if (active) setError(failure.message || 'The Journal could not be opened.')
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const dispatch = useCallback(async action => {
    const journal = await updateRecord('journal', 'journal', record => journalReducer(readJournal(record), action))
    setData(journal)
    setError('')
    return journal
  }, [])

  return { data, error, dispatch }
}
