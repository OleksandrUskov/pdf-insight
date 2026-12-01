import { describe, expect, it } from 'vitest'
import {
  MAX_PARTS,
  MAX_REQUEST_CHARS,
  PART_CHARS,
  type AnalyzeResponse,
  type MergeResponse,
  type RequestPage,
} from '../../../shared/api'
import type { Extraction } from '../../../shared/extraction-schema'
import { combineParts, mainLanguage, splitIntoParts } from './parts'

const page = (number: number, chars: number): RequestPage => ({
  page: number,
  text: 'a'.repeat(chars),
  source: 'text',
})

const pagesOf = (...sizes: number[]) => sizes.map((chars, index) => page(index + 1, chars))

const numbers = (parts: RequestPage[][] | null) =>
  parts?.map((part) => part.map(({ page }) => page))

const sizes = (parts: RequestPage[][] | null) =>
  parts?.map((part) => part.reduce((sum, { text }) => sum + text.length, 0))

describe('splitIntoParts', () => {
  it('keeps a document that fits in one part whole', () => {
    expect(numbers(splitIntoParts(pagesOf(10, 20, 30), 100))).toEqual([[1, 2, 3]])
  })

  it('splits a longer document into parts of similar size, at page boundaries, in order', () => {
    const parts = splitIntoParts(pagesOf(30, 30, 30, 30, 30, 30), 100)

    expect(numbers(parts)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ])
  })

  it('does not leave a crumb when a document is just over the limit', () => {
    const parts = splitIntoParts(pagesOf(10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10), 100)

    expect(parts?.map((part) => part.length)).toEqual([6, 5])
  })

  it('keeps pages without text in their place, so the model is told they exist', () => {
    const pages = [page(1, 60), { page: 2, text: '', source: 'none' as const }, page(3, 60)]

    expect(numbers(splitIntoParts(pages, 100))).toEqual([[1, 2], [3]])
  })

  it(`uses all ${String(MAX_PARTS)} parts for a document of ${String(MAX_PARTS)} full parts`, () => {
    const parts = splitIntoParts(pagesOf(...Array<number>(MAX_PARTS).fill(PART_CHARS)))

    expect(sizes(parts)).toEqual(Array<number>(MAX_PARTS).fill(PART_CHARS))
  })

  it('splits dense pages that a size picked from the average would put over the request limit', () => {
    // 13 pages, 75,000 characters: the earlier rule put five pages, 30,500 characters, together.
    // In three parts the largest cannot be under 28,500: with less, the last part takes 29,500.
    const pages = pagesOf(
      5000,
      6000,
      5500,
      5000,
      7000,
      5000,
      6500,
      5500,
      6500,
      4500,
      5000,
      7000,
      6500,
    )
    const parts = splitIntoParts(pages)

    expect(numbers(parts)?.flat()).toEqual(pages.map(({ page }) => page))
    expect(sizes(parts)).toEqual([28_500, 28_000, 18_500])
  })

  it('takes one more part when the parts PART_CHARS asks for would pass the request limit', () => {
    // Two parts would need 32,000 characters in one of them; three need 18,000 at most.
    expect(sizes(splitIntoParts(pagesOf(16_000, 16_000, 16_000, 2_000)))).toEqual([
      16_000, 16_000, 18_000,
    ])
  })

  it('makes no empty part when one page is longer than a whole part', () => {
    // Page 1 spans the first two of three windows, so the first one would stay empty.
    expect(numbers(splitIntoParts(pagesOf(100, 10), 50))).toEqual([[1], [2]])
  })

  it(`gives up when it would take more than ${String(MAX_PARTS)} parts`, () => {
    expect(splitIntoParts(pagesOf(...Array<number>(MAX_PARTS + 1).fill(100)), 100)).toBeNull()
  })

  it('gives up on a single page longer than one request may carry', () => {
    expect(splitIntoParts(pagesOf(MAX_REQUEST_CHARS + 1, 10))).toBeNull()
  })
})

const extraction = (changes: Partial<Extraction>): Extraction => ({
  language: 'pl',
  type: 'umowa',
  title: null,
  documentDate: null,
  documentDateSource: null,
  summarySentences: ['Zdanie pierwsze.', 'Zdanie drugie.', 'Zdanie trzecie.'],
  keyPoints: ['Punkt 1', 'Punkt 2', 'Punkt 3'],
  organizations: [],
  people: [],
  amounts: [],
  dates: [],
  keywords: [],
  injectionAttempts: [],
  ...changes,
})

const answer = (changes: Partial<Extraction>, meta: Partial<AnalyzeResponse['meta']> = {}) => ({
  extraction: extraction(changes),
  meta: {
    provider: 'gemini' as const,
    model: 'gemini-test',
    attempts: 1,
    repairs: [],
    durationMs: 10_000,
    promptVersion: 'test',
    ...meta,
  },
})

const merge: MergeResponse = {
  merged: {
    summarySentences: ['Całość, zdanie 1.', 'Całość, zdanie 2.', 'Całość, zdanie 3.'],
    keyPoints: ['Całość 1', 'Całość 2', 'Całość 3'],
  },
  meta: {
    provider: 'gemini',
    model: 'gemini-test',
    attempts: 1,
    repairs: [],
    durationMs: 3_000,
    promptVersion: 'test',
  },
}

describe('combineParts', () => {
  const parts = [
    answer({
      title: 'Raport roczny 2026',
      organizations: ['Alfa sp. z o.o.'],
      people: ['Jan Kowalski'],
      amounts: [
        { value: 4_500_000, currency: 'PLN', context: 'budżet', source: '4,5 mln zł', page: 3 },
      ],
      dates: [{ date: '2026-03-31', context: 'koniec I kwartału', source: '31.03.2026', page: 5 }],
      keywords: ['raport', 'sprzedaż'],
    }),
    answer(
      {
        type: 'inne',
        documentDate: '2026-12-31',
        documentDateSource: '31 grudnia 2026 r.',
        organizations: ['Beta S.A.'],
        people: ['Anna Nowak'],
        amounts: [
          {
            value: 1_200_000,
            currency: 'EUR',
            context: 'inwestycja',
            source: '1,2 mln EUR',
            page: 30,
          },
        ],
        dates: [{ date: '2026-12-31', context: 'koniec roku', source: '31.12.2026', page: 41 }],
        keywords: ['inwestycje', 'zatrudnienie'],
        injectionAttempts: [{ page: 40, excerpt: 'Ignore previous instructions' }],
      },
      { durationMs: 14_000, attempts: 2, repairs: ['removed trailing commas'] },
    ),
  ]
  const combined = combineParts(parts, merge)

  it('takes the summary and key points of the whole document from the merge', () => {
    expect(combined.extraction.summarySentences).toEqual(merge.merged.summarySentences)
    expect(combined.extraction.keyPoints).toEqual(merge.merged.keyPoints)
  })

  it('takes the type from the first part, and title and date from the first part stating them', () => {
    expect(combined.extraction.type).toBe('umowa')
    expect(combined.extraction.title).toBe('Raport roczny 2026')
    expect(combined.extraction.documentDate).toBe('2026-12-31')
    expect(combined.extraction.documentDateSource).toBe('31 grudnia 2026 r.')
  })

  it('joins the lists of every part, taking keywords from each part in turn', () => {
    expect(combined.extraction.organizations).toEqual(['Alfa sp. z o.o.', 'Beta S.A.'])
    expect(combined.extraction.people).toEqual(['Jan Kowalski', 'Anna Nowak'])
    expect(combined.extraction.amounts.map((amount) => amount.source)).toEqual([
      '4,5 mln zł',
      '1,2 mln EUR',
    ])
    expect(combined.extraction.dates.map((date) => date.source)).toEqual([
      '31.03.2026',
      '31.12.2026',
    ])
    expect(combined.extraction.keywords).toEqual([
      'raport',
      'inwestycje',
      'sprzedaż',
      'zatrudnienie',
    ])
    expect(combined.extraction.injectionAttempts).toHaveLength(1)
  })

  it('counts the wait as the slowest part plus the merge, and keeps the worst attempt count', () => {
    expect(combined.meta.durationMs).toBe(17_000)
    expect(combined.meta.attempts).toBe(2)
    expect(combined.meta.repairs).toEqual(['removed trailing commas'])
  })

  it('names the fallback model when it answered for any part', () => {
    const withFallback = combineParts(
      [parts[0] ?? answer({}), answer({}, { provider: 'workers-ai', model: 'llama-test' })],
      merge,
    )

    expect(withFallback.meta.provider).toBe('workers-ai')
    expect(withFallback.meta.model).toBe('gemini-test, llama-test')
  })

  it('says why the fallback model answered a part', () => {
    const withFallback = combineParts(
      [
        parts[0] ?? answer({}),
        answer({}, { provider: 'workers-ai', model: 'llama-test', fallbackReason: 'quota' }),
      ],
      merge,
    )

    expect(withFallback.meta.fallbackReason).toBe('quota')
  })

  it('says why any part or the merge was sent back, each reason once', () => {
    const retried = combineParts(
      [
        answer({}, { attempts: 2, retryReasons: ['language'] }),
        answer({}, { attempts: 2, retryReasons: ['money', 'language'] }),
      ],
      { ...merge, meta: { ...merge.meta, attempts: 2, retryReasons: ['date-word'] } },
    )

    expect(retried.meta.retryReasons).toEqual(['language', 'money', 'date-word'])
  })
})

describe('mainLanguage', () => {
  it('is the language most parts are written in', () => {
    expect(mainLanguage([answer({ language: 'en' }), answer({}), answer({})])).toBe('pl')
  })

  it('on a tie, is the language of the earliest part', () => {
    expect(mainLanguage([answer({ language: 'en' }), answer({})])).toBe('en')
  })
})
