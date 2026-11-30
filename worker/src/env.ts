/** Bindings, variables and secrets the Worker receives, as declared in wrangler.jsonc. */
export interface Env {
  /** Secret, set with `wrangler secret put`. */
  GEMINI_API_KEY: string
  GEMINI_MODEL: string
  /** Other Gemini models, comma-separated, asked in order when the first gives no answer. */
  GEMINI_BACKUP_MODELS?: string
  FALLBACK_MODEL: string
  /** Comma-separated list of origins allowed to call the API. */
  ALLOWED_ORIGINS: string
  AI: Ai
  /** Per visitor: analyses and merges. */
  IP_LIMITER: RateLimit
  /** Per visitor: pages read by OCR. */
  OCR_LIMITER: RateLimit
  GLOBAL_LIMITER: RateLimit
  /** Workers KV: daily counters, see `simulation-cap.ts`. */
  COUNTERS: KVNamespace
}
