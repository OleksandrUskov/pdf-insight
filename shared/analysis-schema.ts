import { z } from 'zod'

/**
 * The result format from the brief (section 04). It is the contract between the app and the
 * Worker: the Worker validates the model's answer against it before responding, and the app
 * validates the response again before showing anything.
 *
 * Brief rules encoded here: keys in English, missing information is `null` or `[]`, dates are
 * ISO 8601 (YYYY-MM-DD), currencies are ISO 4217 codes. Fields may be added, never removed.
 */

export const DOCUMENT_TYPES = ['faktura', 'umowa', 'oferta', 'raport', 'inne'] as const

/** YYYY-MM-DD that is also a real calendar day (rejects 2026-02-30). */
const isoDate = z.iso.date()

/** ISO 4217 alphabetic code: PLN, EUR, USD. "zł" must be normalized before validation. */
const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Expected an ISO 4217 code such as PLN')

/** ISO 639-1 language code: pl, en, de. */
const languageCode = z.string().regex(/^[a-z]{2}$/, 'Expected an ISO 639-1 code such as pl')

const nonEmptyText = z.string().trim().min(1)

const modelDocumentSchema = z.object({
  language: languageCode,
  type: z.enum(DOCUMENT_TYPES),
  title: nonEmptyText.nullable(),
  date: isoDate.nullable(),
})

/**
 * What the language model is asked to produce. `fileName` and `pages` are not in it: the app
 * knows them exactly, so the model is never given the chance to get them wrong.
 */
export const modelOutputSchema = z.object({
  document: modelDocumentSchema,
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
    }),
  ),
  dates: z.array(
    z.object({
      date: isoDate,
      context: nonEmptyText,
    }),
  ),
  keywords: z.array(nonEmptyText),
})

/**
 * The complete analysis as the app displays and exports it. `fileName` and `pages` come first,
 * in the same order as the example in the brief.
 */
export const analysisSchema = modelOutputSchema.extend({
  document: z.object({
    fileName: nonEmptyText,
    pages: z.number().int().positive(),
    ...modelDocumentSchema.shape,
  }),
})

export type DocumentType = (typeof DOCUMENT_TYPES)[number]
export type ModelOutput = z.infer<typeof modelOutputSchema>
export type Analysis = z.infer<typeof analysisSchema>

export type ValidationResult<T> = { success: true; data: T } | { success: false; error: string }

/** Validates unknown data (parsed JSON) and returns a readable list of problems on failure. */
export function validateAnalysis(data: unknown): ValidationResult<Analysis> {
  const result = analysisSchema.safeParse(data)
  return result.success
    ? { success: true, data: result.data }
    : { success: false, error: z.prettifyError(result.error) }
}

/** Same as `validateAnalysis`, for the model's raw answer inside the Worker. */
export function validateModelOutput(data: unknown): ValidationResult<ModelOutput> {
  const result = modelOutputSchema.safeParse(data)
  return result.success
    ? { success: true, data: result.data }
    : { success: false, error: z.prettifyError(result.error) }
}
