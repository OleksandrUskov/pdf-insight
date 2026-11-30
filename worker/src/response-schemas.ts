import { z } from 'zod'
import { extractionSchema, mergedSummarySchema, ocrSchema } from '../../shared/extraction-schema'

/**
 * The JSON Schemas the models must answer with, generated once from the shared Zod schemas, so
 * the model and the validator can never disagree. `$schema` is dropped: it is metadata, not a
 * constraint.
 */
function toResponseSchema(schema: z.ZodType): Record<string, unknown> {
  const generated: Record<string, unknown> = { ...z.toJSONSchema(schema) }
  delete generated.$schema
  return generated
}

export const EXTRACTION_JSON_SCHEMA = toResponseSchema(extractionSchema)
export const MERGED_SUMMARY_JSON_SCHEMA = toResponseSchema(mergedSummarySchema)
export const OCR_JSON_SCHEMA = toResponseSchema(ocrSchema)
