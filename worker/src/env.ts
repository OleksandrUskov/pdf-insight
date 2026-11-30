/** Bindings, variables and secrets the Worker receives, as declared in wrangler.jsonc. */
export interface Env {
  /** Secret, set with `wrangler secret put`. */
  GEMINI_API_KEY: string
  GEMINI_MODEL: string
  FALLBACK_MODEL: string
  /** Comma-separated list of origins allowed to call the API. */
  ALLOWED_ORIGINS: string
  AI: Ai
  IP_LIMITER: RateLimit
  GLOBAL_LIMITER: RateLimit
}
