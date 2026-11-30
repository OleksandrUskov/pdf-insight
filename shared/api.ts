import { z } from 'zod'
import { FALLBACK_REASONS } from './analysis-schema'
import { extractionSchema, mergedSummarySchema, ocrSchema } from './extraction-schema'

/** The HTTP contract between the app and the Worker: `POST /api/analyze`. */

/**
 * One request to the Worker carries at most this much text. The size comes from the models, not
 * from taste (decision 0005):
 * - every model in the chain must be able to read any request. The smallest window is the
 *   fallback's: Llama 3.3 70B on Workers AI reads 24,000 tokens, its answer included (8,192 are
 *   kept for it), and the instructions take about 1,550. Measured with Llama's own tokenizer,
 *   Polish text runs at 2.48 characters a token (the test contract: 19,511 characters, 7,855
 *   tokens); 30,000 characters stay inside the window even at 2.2;
 * - Gemini's free tier allows 250,000 input tokens a minute, and at most 12 requests a minute
 *   pass the Worker: 12 requests of this size come to about 182,000 tokens at 2.2 characters a
 *   token. `worker/src/request-budget.test.ts` checks this arithmetic against both limits. That
 *   bounds first attempts: a retry is one more call, and what Gemini refuses goes to the next
 *   model in the chain (decision 0007).
 */
export const MAX_REQUEST_CHARS = 30_000

/**
 * A document with more text than this is analysed in parts (F-08): the browser splits it at page
 * boundaries, the parts are analysed at the same time, and one more call merges their summaries.
 * A part may end up longer than this by part of a page, so it is set below MAX_REQUEST_CHARS.
 */
export const PART_CHARS = 25_000

/**
 * At most this many parts: with the merge call, one long document makes MAX_PARTS + 1 requests,
 * which a visitor's budget of analyses a minute must hold (IP_LIMITER in wrangler.jsonc, checked
 * by request-budget.test.ts).
 */
export const MAX_PARTS = 6

/** The longest document the app analyses; a longer one is refused with a clear message. */
export const MAX_DOCUMENT_CHARS = PART_CHARS * MAX_PARTS

/**
 * Faults the diagnostics panel can inject into a real analysis. They change what the Worker does
 * with a real answer (or skip a provider); they never invent a result.
 */
export const SIMULATIONS = [
  'repairable-json',
  'invalid-then-valid',
  'invalid-twice',
  /** The main model does not answer: the second Gemini model takes over. */
  'primary-down',
  /** No Gemini model answers: Workers AI takes over. At most GEMINI_DOWN_PER_DAY requests a day. */
  'gemini-down',
  'rate-limited',
] as const
export type Simulation = (typeof SIMULATIONS)[number]

/**
 * `gemini-down` sends its request straight to Workers AI, whose free allocation is small and
 * daily, so the Worker takes at most this many such requests a day, for all visitors together.
 * It counts requests, not documents: one analysed in parts uses one for each part and one for the
 * merge. The rest of the allocation stays for real Gemini outages.
 */
export const GEMINI_DOWN_PER_DAY = 5

export const PAGE_SOURCES = ['text', 'ocr', 'none'] as const
export type PageSource = (typeof PAGE_SOURCES)[number]

export const analyzeRequestSchema = z
  .object({
    pageCount: z.number().int().min(1).max(5000),
    pages: z
      .array(
        z.object({
          page: z.number().int().min(1),
          text: z.string(),
          /** How the text was obtained: the PDF's text layer, OCR of a scan, or not at all. */
          source: z.enum(PAGE_SOURCES),
        }),
      )
      .min(1)
      .max(5000),
    /** Set when a long document is analysed in parts: which part of how many this request is. */
    part: z
      .object({
        index: z.number().int().min(1),
        count: z.number().int().min(2).max(MAX_PARTS),
      })
      .refine((part) => part.index <= part.count, { error: 'The part index exceeds the count' })
      .optional(),
    simulate: z.enum(SIMULATIONS).optional(),
  })
  .refine(
    (request) =>
      request.pages.reduce((sum, page) => sum + page.text.length, 0) <= MAX_REQUEST_CHARS,
    { error: `The text is longer than ${String(MAX_REQUEST_CHARS)} characters` },
  )

export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>
export type RequestPage = AnalyzeRequest['pages'][number]

export const analysisMetaSchema = z.object({
  provider: z.enum(['gemini', 'workers-ai']),
  model: z.string(),
  fallbackReason: z.enum(FALLBACK_REASONS).optional(),
  /** Why the models before the one that answered gave no answer: codes only, such as "http-503". */
  failures: z.array(z.string().max(40)).max(20).optional(),
  attempts: z.number().int().min(1),
  /** What was fixed in the model's answer before it was accepted, e.g. a Markdown code fence. */
  repairs: z.array(z.string()),
  durationMs: z.number(),
  promptVersion: z.string(),
  /** Why the first answer was sent back, by kind ("money", "language"); absent when it was not. */
  retryReasons: z.array(z.string().max(40)).max(10).optional(),
})

export type AnalysisMeta = z.infer<typeof analysisMetaSchema>

export const analyzeResponseSchema = z.object({
  extraction: extractionSchema,
  meta: analysisMetaSchema,
})

export type AnalyzeResponse = z.infer<typeof analyzeResponseSchema>

/**
 * `POST /api/merge`: the summaries of the parts of one long document, merged by the model into
 * one summary. The parts' texts were checked when each part was analysed; they are still treated
 * as untrusted data, because they repeat what the document says.
 */
export const mergeRequestSchema = z
  .object({
    language: z.string().regex(/^[a-z]{2}$/),
    parts: z
      .array(
        z.object({
          summarySentences: z.array(z.string().max(1000)).min(1).max(5),
          keyPoints: z.array(z.string().max(500)).max(7),
        }),
      )
      .min(2)
      .max(MAX_PARTS),
    simulate: z.enum(SIMULATIONS).optional(),
  })
  // The same cap as an analysis: whatever the Worker sends a model fits every model in the chain.
  .refine(
    (request) =>
      request.parts
        .flatMap((part) => [...part.summarySentences, ...part.keyPoints])
        .reduce((sum, text) => sum + text.length, 0) <= MAX_REQUEST_CHARS,
    { error: 'The parts are longer than one request may carry' },
  )

export type MergeRequest = z.infer<typeof mergeRequestSchema>

export const mergeResponseSchema = z.object({
  merged: mergedSummarySchema,
  meta: analysisMetaSchema,
})

export type MergeResponse = z.infer<typeof mergeResponseSchema>

/**
 * `POST /api/ocr` (F-10): the image of one scanned page, as base64 JPEG, read by Gemini. One page
 * per request keeps each body small for a free Worker's CPU. At most MAX_OCR_PAGES of a document
 * are read, which a visitor's budget of OCR requests a minute must hold (OCR_LIMITER).
 */
export const MAX_OCR_PAGES = 5
/** About 1.5 MB of JPEG: a page rendered at 1,600 pixels on its long side is far smaller. */
export const MAX_OCR_IMAGE_CHARS = 2_000_000

export const ocrRequestSchema = z.object({
  page: z.number().int().min(1),
  mimeType: z.literal('image/jpeg'),
  image: z
    .string()
    .min(1)
    .max(MAX_OCR_IMAGE_CHARS)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Expected base64'),
})

export type OcrRequest = z.infer<typeof ocrRequestSchema>

export const ocrResponseSchema = ocrSchema.extend({ meta: analysisMetaSchema })

export type OcrResponse = z.infer<typeof ocrResponseSchema>

/** Error codes the Worker returns; the app maps each to a Polish message. */
export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'ORIGIN_NOT_ALLOWED',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'BUSY',
  /** The `gemini-down` simulation has run GEMINI_DOWN_PER_DAY times today. */
  'SIMULATION_LIMIT',
  'AI_INVALID_RESPONSE',
  'AI_UNAVAILABLE',
  'AI_TIMEOUT',
  'INTERNAL',
] as const
export type ApiErrorCode = (typeof API_ERROR_CODES)[number]

export const apiErrorSchema = z.object({
  error: z.object({ code: z.enum(API_ERROR_CODES), requestId: z.string() }),
})
