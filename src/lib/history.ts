import { z } from 'zod'
import { analysisSchema, type Analysis } from '../../shared/analysis-schema'

/**
 * Recent analyses, kept in the browser's localStorage (F-09). Nothing here reaches a server.
 *
 * Storage is treated as untrusted and unreliable: what is read back is validated with the same
 * schema as a fresh result, and a full or blocked storage never breaks the app.
 */

export const HISTORY_KEY = 'pdf-insight:history'
export const HISTORY_LIMIT = 10

/** The part of the Web Storage API the history needs; tests pass a small fake. */
export type HistoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface HistoryEntry {
  id: string
  /** When the analysis was saved, ISO 8601. */
  savedAt: string
  analysis: Analysis
}

const storedSchema = z.object({
  version: z.literal(1),
  entries: z.array(
    z.object({ id: z.string().min(1), savedAt: z.iso.datetime(), analysis: z.unknown() }),
  ),
})

/** localStorage, or null where the browser blocks it (some privacy settings throw on access). */
export function browserStorage(): HistoryStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The saved entries, newest first. Anything unreadable or no longer valid is skipped. */
export function readHistory(storage: HistoryStorage): HistoryEntry[] {
  let raw: string | null
  try {
    raw = storage.getItem(HISTORY_KEY)
  } catch {
    return []
  }
  if (!raw) return []

  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  const stored = storedSchema.safeParse(data)
  if (!stored.success) return []

  return stored.data.entries.flatMap(({ id, savedAt, analysis }) => {
    const valid = analysisSchema.safeParse(analysis)
    return valid.success ? [{ id, savedAt, analysis: valid.data }] : []
  })
}

/** Saves the list; when the browser's quota is full, the oldest entries give way. */
function writeHistory(storage: HistoryStorage, entries: HistoryEntry[]): HistoryEntry[] {
  for (let kept = entries; kept.length > 0; kept = kept.slice(0, -1)) {
    try {
      storage.setItem(HISTORY_KEY, JSON.stringify({ version: 1, entries: kept }))
      return kept
    } catch {
      // Too big for what is left of the quota, or storage is blocked: try with one entry fewer.
    }
  }
  return clearHistory(storage)
}

const sameDocument = (first: Analysis, second: Analysis) =>
  first.document.fileName === second.document.fileName &&
  first.document.pages === second.document.pages

/**
 * Puts a new analysis first. An older analysis of the same file is replaced, so analysing a
 * document again does not fill the list with copies.
 */
export function addToHistory(
  storage: HistoryStorage,
  analysis: Analysis,
  now: Date = new Date(),
  // Not crypto.randomUUID(): it exists only on HTTPS, and a local network address is plain HTTP.
  id = `${String(now.getTime())}-${Math.random().toString(36).slice(2, 10)}`,
): HistoryEntry[] {
  const older = readHistory(storage).filter((entry) => !sameDocument(entry.analysis, analysis))
  const entries = [{ id, savedAt: now.toISOString(), analysis }, ...older]
  return writeHistory(storage, entries.slice(0, HISTORY_LIMIT))
}

export function removeFromHistory(storage: HistoryStorage, id: string): HistoryEntry[] {
  return writeHistory(
    storage,
    readHistory(storage).filter((entry) => entry.id !== id),
  )
}

export function clearHistory(storage: HistoryStorage): HistoryEntry[] {
  try {
    storage.removeItem(HISTORY_KEY)
  } catch {
    // Blocked storage holds nothing to clear.
  }
  return []
}
