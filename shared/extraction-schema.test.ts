import { describe, expect, it } from 'vitest'
import { extractionSchema, type Extraction } from './extraction-schema'

const valid: Extraction = {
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
}

describe('extractionSchema', () => {
  it('accepts a complete answer', () => {
    expect(extractionSchema.safeParse(valid).success).toBe(true)
  })

  // Refused here, an answer costs the Worker's retry; let through, it would cost the whole result.
  it.each([
    ['a blank key point', { keyPoints: ['Punkt 1', 'Punkt 2', '   '] }],
    ['an injection on a page that is no page', { injectionAttempts: [{ page: -1, excerpt: 'x' }] }],
    ['an injection on a fractional page', { injectionAttempts: [{ page: 4.5, excerpt: 'x' }] }],
  ])('refuses %s', (_, changes) => {
    expect(extractionSchema.safeParse({ ...valid, ...changes }).success).toBe(false)
  })

  it('takes a summary of 3 to 5 sentences only, as F-03 asks', () => {
    const sentences = (count: number) =>
      Array.from({ length: count }, (_, index) => `Zdanie ${String(index + 1)}.`)
    const accepts = (count: number) =>
      extractionSchema.safeParse({ ...valid, summarySentences: sentences(count) }).success

    expect([2, 3, 4, 5, 6].map(accepts)).toEqual([false, true, true, true, false])
  })
})
