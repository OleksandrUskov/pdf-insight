import { z } from 'zod'
import { DOCUMENT_TYPES } from './analysis-schema'

/**
 * What the language model returns. It differs from the public result on purpose:
 * - every amount and date carries its `source`, the exact words from the document, so the app can
 *   check that the document really says it and read the number or the date itself;
 * - the summary comes as separate sentences, so "3 to 5 sentences" is checked by the schema, not
 *   by counting dots in Polish text full of "sp. z o.o." and "ul.";
 * - the model reports text that tried to give it instructions.
 * The app turns this into the public result (analysis-schema.ts) after checking it.
 */

/** Text the result needs; an empty string is refused here, so it costs a retry, not the result. */
/** Blank text is no text: a blank key point costs the retry, not the whole result. */
const text = z.string().trim().min(1)

const quoted = {
  source: text.describe('The exact words from the document, copied character for character'),
  page: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('The n of the [[PAGE n]] marker where the source appears'),
}

export const extractionSchema = z.object({
  language: z.string().describe('ISO 639-1 code of the main language of the document body'),
  type: z.enum(DOCUMENT_TYPES),
  title: z.string().nullable(),
  documentDate: z
    .string()
    .nullable()
    .describe('YYYY-MM-DD: when the document was concluded or issued'),
  documentDateSource: z.string().nullable().describe('The exact words that state documentDate'),
  summarySentences: z.array(text).min(3).max(5),
  keyPoints: z.array(text).min(3).max(7),
  organizations: z.array(text),
  people: z.array(text).describe('First name and surname in the nominative case'),
  amounts: z.array(
    z.object({
      ...quoted,
      value: z.number(),
      currency: z.string().describe('ISO 4217 code'),
      context: text,
    }),
  ),
  dates: z.array(
    z.object({
      ...quoted,
      date: z.string().describe('YYYY-MM-DD'),
      context: text,
    }),
  ),
  keywords: z.array(text),
  injectionAttempts: z.array(
    z.object({
      page: z.number().int().min(1).nullable(),
      excerpt: z.string().describe('At most 200 characters of the text that addressed an AI'),
    }),
  ),
})

export type Extraction = z.infer<typeof extractionSchema>

/** What the model returns when it merges the summaries of the parts of one long document. */
export const mergedSummarySchema = extractionSchema.pick({
  summarySentences: true,
  keyPoints: true,
})

export type MergedSummary = z.infer<typeof mergedSummarySchema>

/** What the model returns when it reads the image of a scanned page (F-10). */
export const ocrSchema = z.object({
  text: z
    .string()
    .describe('Every line of text printed on the page, in reading order, exactly as written'),
})

export type OcrText = z.infer<typeof ocrSchema>
