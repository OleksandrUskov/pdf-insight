import { describe, expect, it } from 'vitest'
import { validateAnalysis } from './analysis-schema'
import { briefExample } from './fixtures/brief-example'

/** A copy of the example with some fields replaced; `unknown` because many of them are invalid. */
function withChanges(change: (copy: Record<string, unknown>) => void): unknown {
  const copy = structuredClone(briefExample) as unknown as Record<string, unknown>
  change(copy)
  return copy
}

function documentOf(copy: Record<string, unknown>): Record<string, unknown> {
  return copy.document as Record<string, unknown>
}

describe('validateAnalysis', () => {
  it('accepts an analysis in the format of the brief', () => {
    const result = validateAnalysis(briefExample)

    expect(result).toEqual({ success: true, data: briefExample })
  })

  it('keeps the document fields in the order of the brief', () => {
    const result = validateAnalysis(briefExample)

    expect(result.success && Object.keys(result.data.document)).toEqual([
      'fileName',
      'pages',
      'language',
      'type',
      'title',
      'date',
    ])
  })

  it('accepts missing information given as null and empty lists', () => {
    const result = validateAnalysis(
      withChanges((copy) => {
        documentOf(copy).title = null
        documentOf(copy).date = null
        copy.entities = { organizations: [], people: [] }
        copy.amounts = []
        copy.dates = []
        copy.keywords = []
      }),
    )

    expect(result.success).toBe(true)
  })

  it.each(['01.10.2026', '2026-13-01', '2026-02-30', '2026-10-01T10:00:00Z'])(
    'rejects %s as a date: only real YYYY-MM-DD days pass',
    (date) => {
      const result = validateAnalysis(
        withChanges((copy) => {
          copy.dates = [{ date, context: 'termin płatności' }]
        }),
      )

      expect(result.success).toBe(false)
    },
  )

  it.each(['zł', 'pln', 'PLNX'])('rejects %s as a currency: only ISO 4217 codes pass', (code) => {
    const result = validateAnalysis(
      withChanges((copy) => {
        copy.amounts = [{ value: 100, currency: code, context: 'opłata' }]
      }),
    )

    expect(result.success).toBe(false)
  })

  it('rejects an amount written as text instead of a number', () => {
    const result = validateAnalysis(
      withChanges((copy) => {
        copy.amounts = [{ value: '12 500,00', currency: 'PLN', context: 'wynagrodzenie' }]
      }),
    )

    expect(result.success).toBe(false)
  })

  it('rejects a document type outside the list in the brief', () => {
    const result = validateAnalysis(
      withChanges((copy) => {
        documentOf(copy).type = 'contract'
      }),
    )

    expect(result.success).toBe(false)
  })

  it.each(['pol', 'PL', ''])('rejects %j as a language: only ISO 639-1 codes pass', (language) => {
    const result = validateAnalysis(
      withChanges((copy) => {
        documentOf(copy).language = language
      }),
    )

    expect(result.success).toBe(false)
  })

  // The brief asks for 3-7 key points; its own example is shortened to one.
  it.each([2, 8])('rejects %i key points: the brief asks for 3 to 7', (count) => {
    const result = validateAnalysis(
      withChanges((copy) => {
        copy.keyPoints = Array.from({ length: count }, (_, index) => `Punkt ${String(index + 1)}`)
      }),
    )

    expect(result.success).toBe(false)
  })

  it.each([0, 2.5])('rejects %s as a page count', (pages) => {
    const result = validateAnalysis(
      withChanges((copy) => {
        documentOf(copy).pages = pages
      }),
    )

    expect(result.success).toBe(false)
  })

  it('names the missing field in the error message', () => {
    const result = validateAnalysis(
      withChanges((copy) => {
        delete copy.summary
      }),
    )

    expect(result.success).toBe(false)
    expect(!result.success && result.error).toContain('summary')
  })
})
