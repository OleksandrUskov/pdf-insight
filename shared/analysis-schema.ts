import { z } from 'zod'

/**
 * The result format from the brief (section 04): what the app displays and what the user
 * downloads. The app validates every result against it before showing anything.
 *
 * Brief rules encoded here: keys in English, missing information is `null` or `[]`, dates are
 * ISO 8601 (YYYY-MM-DD), currencies are ISO 4217 codes. The brief allows adding fields, never
 * removing them; the added ones are optional and marked below.
 */

export const DOCUMENT_TYPES = ['faktura', 'umowa', 'oferta', 'raport', 'inne'] as const
export const DATE_PRECISIONS = ['day', 'month', 'quarter'] as const

/** YYYY-MM-DD that is also a real calendar day (rejects 2026-02-30). */
const isoDate = z.iso.date()

/** ISO 4217 alphabetic code: PLN, EUR, USD. "zł" is normalized before validation. */
const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Expected an ISO 4217 code such as PLN')

/** ISO 639-1 language code: pl, en, de. */
const languageCode = z.string().regex(/^[a-z]{2}$/, 'Expected an ISO 639-1 code such as pl')

const nonEmptyText = z.string().trim().min(1)

/** Added: the exact words in the document an item was read from, and its page. */
const evidence = {
  source: nonEmptyText.optional(),
  page: z.number().int().positive().nullable().optional(),
}

/**
 * Why the fallback model answered instead of Gemini: Gemini's quota was used up (HTTP 429), it
 * did not answer in time, or it failed in another way.
 */
export const FALLBACK_REASONS = ['quota', 'timeout', 'error'] as const
export type FallbackReason = (typeof FALLBACK_REASONS)[number]

/** Added: how the result was produced, so it can be traced and explained. */
export const resultMetaSchema = z.object({
  generatedAt: z.iso.datetime(),
  provider: z.string(),
  model: z.string(),
  /** Set when the fallback model answered because Gemini did not. */
  fallbackReason: z.enum(FALLBACK_REASONS).optional(),
  attempts: z.number().int().min(1),
  repairs: z.array(z.string()),
  durationMs: z.number(),
  promptVersion: z.string(),
  /** Why the model's first answer was sent back, by kind ("money", "language"); absent if not. */
  retryReasons: z.array(z.string().max(40)).max(10).optional(),
  pagesWithoutText: z.array(z.number().int().positive()),
  /** Scanned pages whose text was read by OCR (F-10); absent in results saved before it. */
  ocrPages: z.array(z.number().int().positive()).optional(),
  injectionPages: z.array(z.number().int().positive()),
  /** Items the model gave that could not be found in the document, so they were left out. */
  dropped: z.array(z.object({ field: z.string(), value: z.string(), reason: z.string() })),
  /** Summary sentences or key points naming an amount the document does not state. */
  unverifiedSentences: z.array(z.string()),
  /** The number of parts a long document was analysed in (F-08); absent when it was sent whole. */
  parts: z.number().int().min(2).optional(),
})

export const analysisSchema = z.object({
  document: z.object({
    fileName: nonEmptyText,
    pages: z.number().int().positive(),
    language: languageCode,
    type: z.enum(DOCUMENT_TYPES),
    title: nonEmptyText.nullable(),
    date: isoDate.nullable(),
  }),
  summary: nonEmptyText,
  keyPoints: z.array(nonEmptyText).min(3).max(7),
  entities: z.object({
    organizations: z.array(nonEmptyText),
    people: z.array(nonEmptyText),
  }),
  amounts: z.array(
    z.object({
      // Zod 4 numbers already reject Infinity and NaN.
      value: z.number(),
      currency: currencyCode,
      context: nonEmptyText,
      ...evidence,
    }),
  ),
  dates: z.array(
    z.object({
      date: isoDate,
      context: nonEmptyText,
      /** Added: a month or a quarter is given as its first day; this says which it was. */
      precision: z.enum(DATE_PRECISIONS).optional(),
      ...evidence,
    }),
  ),
  keywords: z.array(nonEmptyText),
  meta: resultMetaSchema.optional(),
})

export type DocumentType = (typeof DOCUMENT_TYPES)[number]
export type Analysis = z.infer<typeof analysisSchema>
export type ResultMeta = z.infer<typeof resultMetaSchema>

export type ValidationResult<T> = { success: true; data: T } | { success: false; error: string }

/** Validates unknown data (parsed JSON) and returns a readable list of problems on failure. */
export function validateAnalysis(data: unknown): ValidationResult<Analysis> {
  const result = analysisSchema.safeParse(data)
  return result.success
    ? { success: true, data: result.data }
    : { success: false, error: z.prettifyError(result.error) }
}
