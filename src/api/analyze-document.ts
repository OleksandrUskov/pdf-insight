import type { z } from 'zod'
import {
  analyzeResponseSchema,
  apiErrorSchema,
  MAX_DOCUMENT_CHARS,
  mergeResponseSchema,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type ApiErrorCode,
  type MergeRequest,
  type MergeResponse,
  type OcrRequest,
  type OcrResponse,
  ocrResponseSchema,
} from '../../shared/api'
import { combineParts, mainLanguage, splitIntoParts } from '../lib/analysis/parts'
import type { ExtractedDocument, ExtractedPage } from '../lib/pdf/extract-text'

/** The only code that talks to the backend. The address comes from VITE_API_URL at build time. */

/** Longer than the Worker's own 50-second deadline, so the Worker's answer always arrives first. */
const REQUEST_TIMEOUT_MS = 60_000

/** Faults the diagnostics panel can trigger without the server: what a lost connection looks like. */
export const CLIENT_FAULTS = ['network-error', 'timeout'] as const
export type ClientFault = (typeof CLIENT_FAULTS)[number]

export type ApiProblem =
  | ApiErrorCode
  | 'NO_API_URL'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE'
  | 'DOCUMENT_TOO_LONG'
  | 'PAGES_TOO_LONG'

export class ApiError extends Error {
  readonly problem: ApiProblem

  constructor(problem: ApiProblem, options?: ErrorOptions) {
    super(`Analysis request failed: ${problem}`, options)
    this.name = 'ApiError'
    this.problem = problem
  }
}

/** One POST to the Worker, with the answer validated against the schema of that endpoint. */
async function postJson<T>(
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  clientFault?: ClientFault,
): Promise<T> {
  const baseUrl = import.meta.env.VITE_API_URL
  if (!baseUrl) throw new ApiError('NO_API_URL')
  if (clientFault === 'network-error') throw new ApiError('NETWORK')
  if (clientFault === 'timeout') throw new ApiError('TIMEOUT')

  let response: Response
  try {
    response = await fetch(new URL(path, baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
    throw new ApiError(timedOut ? 'TIMEOUT' : 'NETWORK', { cause: error })
  }

  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(data)
    throw new ApiError(parsed.success ? parsed.data.error.code : 'INTERNAL')
  }

  // The answer is validated here too: the app trusts the shape of nothing it did not produce.
  const parsed = schema.safeParse(data)
  if (!parsed.success) throw new ApiError('INVALID_RESPONSE', { cause: parsed.error })
  return parsed.data
}

export function requestAnalysis(
  request: AnalyzeRequest,
  clientFault?: ClientFault,
): Promise<AnalyzeResponse> {
  return postJson('/api/analyze', request, analyzeResponseSchema, clientFault)
}

export function requestMerge(
  request: MergeRequest,
  clientFault?: ClientFault,
): Promise<MergeResponse> {
  return postJson('/api/merge', request, mergeResponseSchema, clientFault)
}

export function requestOcr(request: OcrRequest): Promise<OcrResponse> {
  return postJson('/api/ocr', request, ocrResponseSchema)
}

/**
 * Reads the scanned pages of a document with OCR (F-10), all at the same time. A page that cannot
 * be read keeps no text, and the analysis goes on without it; the user is told which page it was.
 * A page whose request failed keeps its image, so a retry can read it again; a page OCR answered
 * for drops it, even when the answer was empty.
 */
export async function recognizeScans(
  document: ExtractedDocument,
  onProgress?: (done: number, total: number) => void,
): Promise<ExtractedDocument> {
  const scans = document.pages.filter((page) => page.image)
  if (scans.length === 0) return document

  let done = 0
  onProgress?.(done, scans.length)
  const answered = new Map<number, string>()
  await Promise.all(
    scans.map(async ({ pageNumber, image }) => {
      try {
        if (!image) return
        const { text } = await requestOcr({
          page: pageNumber,
          mimeType: image.mimeType,
          image: image.data,
        })
        answered.set(pageNumber, text.trim())
      } catch {
        // Left without text: the warnings name the page.
      } finally {
        done++
        onProgress?.(done, scans.length)
      }
    }),
  )

  const pages = document.pages.map((page): ExtractedPage => {
    const text = answered.get(page.pageNumber)
    if (text) return { pageNumber: page.pageNumber, text, source: 'ocr' }
    const unread = { pageNumber: page.pageNumber, text: page.text, source: page.source }
    return text === undefined && page.image ? { ...unread, image: page.image } : unread
  })
  return { ...document, pages }
}

/** How far a long document has got: parts answered so far, and whether the merge is running. */
export interface PartsProgress {
  done: number
  total: number
  merging: boolean
}

/** The Worker limits each sentence it is asked to merge; a longer one is cut, not refused. */
const MAX_MERGED_SENTENCE = 1000
const MAX_MERGED_POINT = 500

/**
 * Analyses the text of a document. Up to one part's worth of text goes in one request; a longer
 * document is split at page boundaries, its parts are analysed at the same time, and one more
 * request merges their summaries (F-08). Faults from the diagnostics panel apply to every request.
 */
export async function analyzeText(
  request: AnalyzeRequest,
  options: { clientFault?: ClientFault; onProgress?: (progress: PartsProgress) => void } = {},
): Promise<{ response: AnalyzeResponse; parts: number }> {
  const { clientFault, onProgress } = options
  const split = splitIntoParts(request.pages)
  if (!split) {
    // Either the document is over the length limit, or its pages hold so much text that no split
    // between pages keeps every part within one request: the user is told which.
    const characters = request.pages.reduce((sum, page) => sum + page.text.length, 0)
    throw new ApiError(characters > MAX_DOCUMENT_CHARS ? 'DOCUMENT_TOO_LONG' : 'PAGES_TOO_LONG')
  }
  if (split.length === 1) return { response: await requestAnalysis(request, clientFault), parts: 1 }

  const total = split.length
  let done = 0
  onProgress?.({ done, total, merging: false })
  const answers = await Promise.all(
    split.map(async (pages, index) => {
      const answer = await requestAnalysis(
        { ...request, pages, part: { index: index + 1, count: total } },
        clientFault,
      )
      done++
      onProgress?.({ done, total, merging: false })
      return answer
    }),
  )

  onProgress?.({ done, total, merging: true })
  const merge = await requestMerge(
    {
      language: mainLanguage(answers),
      parts: answers.map(({ extraction }) => ({
        summarySentences: extraction.summarySentences.map((sentence) =>
          sentence.slice(0, MAX_MERGED_SENTENCE),
        ),
        keyPoints: extraction.keyPoints.map((point) => point.slice(0, MAX_MERGED_POINT)),
      })),
      ...(request.simulate ? { simulate: request.simulate } : {}),
    },
    clientFault,
  )
  return { response: combineParts(answers, merge), parts: total }
}
