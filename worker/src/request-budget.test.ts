import { describe, expect, it } from 'vitest'
import { MAX_OCR_PAGES, MAX_PARTS, MAX_REQUEST_CHARS, PART_CHARS } from '../../shared/api'
import wranglerConfig from '../wrangler.jsonc?raw'
import { FALLBACK_WINDOW_TOKENS, MAX_OUTPUT_TOKENS } from './providers'

/**
 * Measured on 30.11.2026 with Llama 3.3's own tokenizer (Workers AI, usage.prompt_tokens):
 * the system prompt with the chat template is 1,350 tokens; the test contract, 19,511 characters
 * of Polish, is 7,855 tokens, 2.48 characters a token. The floor below leaves room for text
 * denser in numbers and abbreviations than the contract.
 */
const INSTRUCTION_TOKENS = 1_350 + 200
const CHARACTERS_PER_TOKEN_FLOOR = 2.2

/** A rate limit of the Worker, in requests a minute, read from its configuration: limit and period. */
function requestsPerMinute(name: string): number {
  const found = new RegExp(
    String.raw`"name":\s*"${name}"[^}]*"limit":\s*(\d+),\s*"period":\s*(\d+)`,
  ).exec(wranglerConfig)
  if (!found?.[1] || !found[2]) throw new Error(`${name} not found in wrangler.jsonc`)
  return (Number(found[1]) * 60) / Number(found[2])
}

/** The largest document: five scanned pages read by OCR, six parts, and the merge. */
const LARGEST_DOCUMENT = { ocr: MAX_OCR_PAGES, analysis: MAX_PARTS + 1 }

describe('the request budget', () => {
  it('fits the largest request into the fallback model, its answer included', () => {
    const textTokens = Math.ceil(MAX_REQUEST_CHARS / CHARACTERS_PER_TOKEN_FLOOR)

    expect(textTokens + INSTRUCTION_TOKENS + MAX_OUTPUT_TOKENS).toBeLessThanOrEqual(
      FALLBACK_WINDOW_TOKENS,
    )
  })

  it('keeps a part below the request limit, with room for the page that ends it', () => {
    expect(MAX_REQUEST_CHARS - PART_CHARS).toBeGreaterThanOrEqual(5_000)
  })

  it('keeps a minute of first attempts at the largest size under the free Gemini limits', () => {
    // Free tier of gemini-3.5-flash-lite for this project, from AI Studio on 30.11.2026: 15
    // requests and 250,000 input tokens a minute. Gemini counts Polish text at about Llama's rate:
    // 191,276 input tokens for that day's 19 requests, mostly the test contract. A retry is one
    // more call on top; what the primary refuses then goes to the second Gemini model, which has
    // limits of its own (decision 0007).
    const perMinute = requestsPerMinute('GLOBAL_LIMITER')
    const requestTokens = Math.ceil(MAX_REQUEST_CHARS / CHARACTERS_PER_TOKEN_FLOOR)

    expect(perMinute).toBeLessThan(15)
    expect(perMinute * (requestTokens + INSTRUCTION_TOKENS)).toBeLessThan(250_000)
  })

  it('lets one visitor send the largest document within a minute, every request of it', () => {
    expect(requestsPerMinute('IP_LIMITER')).toBeGreaterThanOrEqual(LARGEST_DOCUMENT.analysis)
    expect(requestsPerMinute('OCR_LIMITER')).toBeGreaterThanOrEqual(LARGEST_DOCUMENT.ocr)
    expect(requestsPerMinute('GLOBAL_LIMITER')).toBeGreaterThanOrEqual(
      LARGEST_DOCUMENT.analysis + LARGEST_DOCUMENT.ocr,
    )
  })
})
