import { describe, expect, it } from 'vitest'
import type { Analysis } from '../../shared/analysis-schema'
import { briefExample } from '../../shared/fixtures/brief-example'
import {
  addToHistory,
  clearHistory,
  HISTORY_KEY,
  HISTORY_LIMIT,
  readHistory,
  removeFromHistory,
  type HistoryStorage,
} from './history'

/** Web Storage in a Map, which can refuse writes over a size (a full quota) or refuse everything. */
class FakeStorage implements HistoryStorage {
  readonly items = new Map<string, string>()
  private readonly quota: number
  private readonly blocked: boolean

  constructor(quota = Number.POSITIVE_INFINITY, blocked = false) {
    this.quota = quota
    this.blocked = blocked
  }

  getItem(key: string): string | null {
    if (this.blocked) throw new DOMException('Access denied', 'SecurityError')
    return this.items.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    if (this.blocked) throw new DOMException('Access denied', 'SecurityError')
    if (value.length > this.quota) throw new DOMException('Quota exceeded', 'QuotaExceededError')
    this.items.set(key, value)
  }

  removeItem(key: string): void {
    if (this.blocked) throw new DOMException('Access denied', 'SecurityError')
    this.items.delete(key)
  }
}

function analysisOf(fileName: string, pages = 4): Analysis {
  const copy = structuredClone(briefExample)
  copy.document.fileName = fileName
  copy.document.pages = pages
  return copy
}

const minute = (minutes: number) => new Date(Date.UTC(2026, 10, 30, 15, minutes))

const fileNames = (storage: HistoryStorage) =>
  readHistory(storage).map((entry) => entry.analysis.document.fileName)

describe('history', () => {
  it('is empty when nothing has been saved', () => {
    expect(readHistory(new FakeStorage())).toEqual([])
  })

  it('gives back a saved analysis unchanged, with the time it was saved', () => {
    const storage = new FakeStorage()

    addToHistory(storage, briefExample, minute(40), 'first')

    expect(readHistory(storage)).toEqual([
      { id: 'first', savedAt: '2026-11-30T15:40:00.000Z', analysis: briefExample },
    ])
  })

  it('lists the newest analysis first', () => {
    const storage = new FakeStorage()

    addToHistory(storage, analysisOf('a.pdf'), minute(1))
    addToHistory(storage, analysisOf('b.pdf'), minute(2))

    expect(fileNames(storage)).toEqual(['b.pdf', 'a.pdf'])
  })

  it('replaces an older analysis of the same file instead of keeping a copy', () => {
    const storage = new FakeStorage()

    addToHistory(storage, analysisOf('umowa.pdf'), minute(1))
    addToHistory(storage, analysisOf('faktura.pdf'), minute(2))
    const entries = addToHistory(storage, analysisOf('umowa.pdf'), minute(3))

    expect(entries.map((entry) => entry.savedAt)).toEqual([
      '2026-11-30T15:03:00.000Z',
      '2026-11-30T15:02:00.000Z',
    ])
  })

  it('keeps a different file with the same name but another page count', () => {
    const storage = new FakeStorage()

    addToHistory(storage, analysisOf('scan.pdf', 2), minute(1))
    addToHistory(storage, analysisOf('scan.pdf', 5), minute(2))

    expect(readHistory(storage)).toHaveLength(2)
  })

  it(`keeps only the ${String(HISTORY_LIMIT)} newest analyses`, () => {
    const storage = new FakeStorage()

    for (let order = 1; order <= HISTORY_LIMIT + 2; order++) {
      addToHistory(storage, analysisOf(`${String(order)}.pdf`), minute(order))
    }

    const names = fileNames(storage)
    expect(names).toHaveLength(HISTORY_LIMIT)
    expect(names[0]).toBe(`${String(HISTORY_LIMIT + 2)}.pdf`)
    expect(names).not.toContain('1.pdf')
    expect(names).not.toContain('2.pdf')
  })

  it('removes one entry, and clears them all', () => {
    const storage = new FakeStorage()
    addToHistory(storage, analysisOf('a.pdf'), minute(1), 'a')
    addToHistory(storage, analysisOf('b.pdf'), minute(2), 'b')

    expect(removeFromHistory(storage, 'a').map((entry) => entry.id)).toEqual(['b'])
    expect(clearHistory(storage)).toEqual([])
    expect(storage.items.has(HISTORY_KEY)).toBe(false)
  })

  it('ignores saved data that is not JSON or not in the expected shape', () => {
    const storage = new FakeStorage()

    for (const saved of ['{not json', '[]', '{"version":2,"entries":[]}', '{"version":1}']) {
      storage.setItem(HISTORY_KEY, saved)
      expect(readHistory(storage)).toEqual([])
    }
  })

  it('skips an entry that no longer matches the result schema and keeps the others', () => {
    const storage = new FakeStorage()
    const broken = { ...analysisOf('broken.pdf'), keyPoints: [] }
    storage.setItem(
      HISTORY_KEY,
      JSON.stringify({
        version: 1,
        entries: [
          { id: 'broken', savedAt: '2026-11-30T15:02:00.000Z', analysis: broken },
          { id: 'good', savedAt: '2026-11-30T15:01:00.000Z', analysis: briefExample },
        ],
      }),
    )

    expect(readHistory(storage).map((entry) => entry.id)).toEqual(['good'])
  })

  it('drops the oldest entries when the browser quota is full', () => {
    const measure = new FakeStorage()
    addToHistory(measure, analysisOf('a.pdf'), minute(1), 'a')
    addToHistory(measure, analysisOf('b.pdf'), minute(2), 'b')
    const twoEntries = measure.items.get(HISTORY_KEY)?.length ?? 0
    const storage = new FakeStorage(twoEntries)

    addToHistory(storage, analysisOf('a.pdf'), minute(1), 'a')
    addToHistory(storage, analysisOf('b.pdf'), minute(2), 'b')
    const entries = addToHistory(storage, analysisOf('c.pdf'), minute(3), 'c')

    expect(entries.map((entry) => entry.id)).toEqual(['c', 'b'])
    expect(fileNames(storage)).toEqual(['c.pdf', 'b.pdf'])
  })

  it('never throws when the browser blocks storage', () => {
    const storage = new FakeStorage(Number.POSITIVE_INFINITY, true)

    expect(readHistory(storage)).toEqual([])
    expect(addToHistory(storage, briefExample)).toEqual([])
    expect(removeFromHistory(storage, 'a')).toEqual([])
    expect(clearHistory(storage)).toEqual([])
  })
})
