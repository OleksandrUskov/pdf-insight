import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_DOCUMENT_CHARS, PART_CHARS, type AnalyzeRequest } from '../../shared/api'
import type { Extraction } from '../../shared/extraction-schema'
import { analyzeText, ApiError, type PartsProgress } from './analyze-document'

const extraction: Extraction = {
  language: 'pl',
  type: 'raport',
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
}

const meta = {
  provider: 'gemini',
  model: 'gemini-test',
  attempts: 1,
  repairs: [],
  durationMs: 1000,
  promptVersion: 'test',
}

const merged = {
  summarySentences: ['Całość 1.', 'Całość 2.', 'Całość 3.'],
  keyPoints: ['A', 'B', 'C'],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const pathOf = (input: RequestInfo | URL) =>
  input instanceof URL
    ? input.pathname
    : new URL(typeof input === 'string' ? input : input.url).pathname

/** The Worker, answering each endpoint, and remembering what it was sent. */
const worker = vi.fn<typeof fetch>((input) =>
  Promise.resolve(
    pathOf(input) === '/api/merge' ? json({ merged, meta }) : json({ extraction, meta }),
  ),
)

const sent = () =>
  worker.mock.calls.map(([input, init]) => ({
    path: pathOf(input),
    body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>,
  }))

const documentOf = (...pageChars: number[]): AnalyzeRequest => ({
  pageCount: pageChars.length,
  pages: pageChars.map((chars, index) => ({
    page: index + 1,
    text: 'a'.repeat(chars),
    source: 'text',
  })),
})

beforeEach(() => {
  vi.stubEnv('VITE_API_URL', 'https://api.test')
  vi.stubGlobal('fetch', worker)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  worker.mockClear()
})

describe('analyzeText', () => {
  it('sends a document that fits in one part in one request', async () => {
    const { parts } = await analyzeText(documentOf(1000, 1000))

    expect(parts).toBe(1)
    expect(sent()).toHaveLength(1)
    expect(sent()[0]?.body.part).toBeUndefined()
  })

  it('analyses a long document in parts, then merges their summaries', async () => {
    const third = Math.floor(PART_CHARS * 0.9)

    const { response, parts } = await analyzeText(documentOf(third, third, third))

    expect(parts).toBe(3)
    const requests = sent()
    expect(requests.map((request) => request.path)).toEqual([
      '/api/analyze',
      '/api/analyze',
      '/api/analyze',
      '/api/merge',
    ])
    expect(requests.slice(0, 3).map((request) => request.body.part)).toEqual([
      { index: 1, count: 3 },
      { index: 2, count: 3 },
      { index: 3, count: 3 },
    ])
    expect(response.extraction.summarySentences).toEqual(merged.summarySentences)
  })

  it('reports each finished part, then the merge', async () => {
    const third = Math.floor(PART_CHARS * 0.9)
    const progress: PartsProgress[] = []

    await analyzeText(documentOf(third, third, third), {
      onProgress: (step) => progress.push(step),
    })

    expect(
      progress.map(({ done, merging }) => `${String(done)}${merging ? ' merging' : ''}`),
    ).toEqual(['0', '1', '2', '3', '3 merging'])
  })

  it('applies a fault from the diagnostics panel to every request', async () => {
    const half = Math.floor(PART_CHARS * 0.75)

    await analyzeText({ ...documentOf(half, half), simulate: 'invalid-then-valid' })

    expect(sent().map((request) => request.body.simulate)).toEqual([
      'invalid-then-valid',
      'invalid-then-valid',
      'invalid-then-valid',
    ])
  })

  it('refuses a document too long to split, without sending anything', async () => {
    const pages = Math.ceil(MAX_DOCUMENT_CHARS / 50_000) + 2

    await expect(analyzeText(documentOf(...Array<number>(pages).fill(50_000)))).rejects.toEqual(
      new ApiError('DOCUMENT_TOO_LONG'),
    )
    expect(worker).not.toHaveBeenCalled()
  })

  it('turns an error answer of the Worker into its code', async () => {
    worker.mockResolvedValueOnce(json({ error: { code: 'RATE_LIMITED', requestId: 'r1' } }, 429))

    await expect(analyzeText(documentOf(1000))).rejects.toMatchObject({ problem: 'RATE_LIMITED' })
  })
})
