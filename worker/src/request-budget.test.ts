import { describe, expect, it } from 'vitest'
import { MAX_REQUEST_CHARS, PART_CHARS } from '../../shared/api'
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

/** The Worker's limit for all visitors together, read from its configuration. */
function globalRequestsPerMinute(): number {
  const limit = /"name":\s*"GLOBAL_LIMITER"[^}]*"limit":\s*(\d+)/.exec(wranglerConfig)?.[1]
  if (!limit) throw new Error('GLOBAL_LIMITER not found in wrangler.jsonc')
  return Number(limit)
}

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

  it('keeps a minute of the largest requests under the free Gemini limits', () => {
    // Free tier of gemini-3.5-flash-lite for this project, from AI Studio on 30.11.2026: 15
    // requests and 250,000 input tokens a minute. Gemini counts Polish text at about Llama's rate:
    // 191,276 input tokens for that day's 19 requests, mostly the test contract.
    const perMinute = globalRequestsPerMinute()
    const requestTokens = Math.ceil(MAX_REQUEST_CHARS / CHARACTERS_PER_TOKEN_FLOOR)

    expect(perMinute).toBeLessThan(15)
    expect(perMinute * (requestTokens + INSTRUCTION_TOKENS)).toBeLessThan(250_000)
  })
})
