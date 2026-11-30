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
})
