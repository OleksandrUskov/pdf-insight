import { useCallback, useEffect, useState } from 'react'
import type { Analysis } from '../../shared/analysis-schema'
import {
  addToHistory,
  browserStorage,
  clearHistory,
  HISTORY_KEY,
  readHistory,
  removeFromHistory,
  textFingerprint,
  type HistoryEntry,
} from '../lib/history'

/** The saved analyses and the actions on them; empty where the browser blocks storage. */
export function useHistory() {
  const [storage] = useState(browserStorage)
  const [entries, setEntries] = useState<HistoryEntry[]>(() =>
    storage ? readHistory(storage) : [],
  )

  // Another tab of the app may change the history; the storage event reports it here.
  useEffect(() => {
    if (!storage) return
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === HISTORY_KEY) setEntries(readHistory(storage))
    }
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
    }
  }, [storage])

  const add = useCallback(
    (analysis: Analysis, analysed: { pages: readonly { text: string }[] }) => {
      if (storage) setEntries(addToHistory(storage, analysis, textFingerprint(analysed.pages)))
    },
    [storage],
  )

  const remove = useCallback(
    (id: string) => {
      if (storage) setEntries(removeFromHistory(storage, id))
    },
    [storage],
  )

  const clear = useCallback(() => {
    if (storage) setEntries(clearHistory(storage))
  }, [storage])

  return { entries, add, remove, clear }
}
