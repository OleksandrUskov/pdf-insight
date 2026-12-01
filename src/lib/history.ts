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
  /** The analysed text's fingerprint; entries saved before it was kept have none. */
  fingerprint?: string
  analysis: Analysis
}

const storedSchema = z.object({
  version: z.literal(1),
  entries: z.array(
    z.object({
      id: z.string().min(1),
      savedAt: z.iso.datetime(),
      fingerprint: z.string().min(1).optional(),
      analysis: z.unknown(),
    }),
  ),
})

/**
 * Identifies a document by the text that was analysed, not by its file name: two invoices saved
 * as faktura.pdf are two documents. FNV-1a over the text, with its length, is enough to tell
 * apart the few documents the history holds. Not crypto.subtle, which exists only on HTTPS.
 */
export function textFingerprint(pages: readonly { text: string }[]): string {
  const text = pages.map((page) => page.text).join('\f')
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
  }
  return `${String(text.length)}:${(hash >>> 0).toString(16)}`
}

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

  return stored.data.entries.flatMap(({ id, savedAt, fingerprint, analysis }) => {
    const valid = analysisSchema.safeParse(analysis)
    return valid.success ? [{ id, savedAt, fingerprint, analysis: valid.data }] : []
  })
}

/**
 * Saves the list; when the browser's quota is full, the oldest entries give way. When even the
 * newest alone does not fit, what is stored stays as it was: a failed write changes nothing. An
 * empty list, left when the last entry is removed, clears what is stored.
 */
function writeHistory(storage: HistoryStorage, entries: HistoryEntry[]): HistoryEntry[] {
  if (entries.length === 0) return clearHistory(storage)
  for (let kept = entries; kept.length > 0; kept = kept.slice(0, -1)) {
    try {
      storage.setItem(HISTORY_KEY, JSON.stringify({ version: 1, entries: kept }))
      return kept
    } catch {
      // Too big for what is left of the quota, or storage is blocked: try with one entry fewer.
    }
  }
  return readHistory(storage)
}

/**
 * Puts a new analysis first. An older analysis of the same text is replaced, so analysing a
 * document again does not fill the list with copies; another document under the same file name
 * is kept. An entry without a fingerprint is never taken for the same document.
 */
export function addToHistory(
  storage: HistoryStorage,
  analysis: Analysis,
  fingerprint: string,
  now: Date = new Date(),
  // Not crypto.randomUUID(): it exists only on HTTPS, and a local network address is plain HTTP.
  id = `${String(now.getTime())}-${Math.random().toString(36).slice(2, 10)}`,
): HistoryEntry[] {
  const older = readHistory(storage).filter((entry) => entry.fingerprint !== fingerprint)
  const entries = [{ id, savedAt: now.toISOString(), fingerprint, analysis }, ...older]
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
