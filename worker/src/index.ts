import {
  analyzeRequestSchema,
  MAX_OCR_IMAGE_CHARS,
  MAX_REQUEST_CHARS,
  mergeRequestSchema,
  ocrRequestSchema,
  type AnalysisMeta,
  type ApiErrorCode,
  type Simulation,
} from '../../shared/api'
import {
  AiInvalidError,
  AiUnavailableError,
  analyzeDocument,
  mergeSummaries,
  recognizePage,
  type Providers,
} from './analyze'
import type { Env } from './env'
import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  parseAllowedOrigins,
  preflightHeaders,
  readBodyWithLimit,
} from './http'
import { geminiProvider, workersAiProvider } from './providers'
import { takeGeminiDownRun } from './simulation-cap'

/** The JSON body of the longest allowed text request: Polish letters take two bytes in UTF-8. */
const MAX_TEXT_BODY_BYTES = MAX_REQUEST_CHARS * 3
/** A page image is base64, one byte a character, plus a few fields. */
const MAX_OCR_BODY_BYTES = MAX_OCR_IMAGE_CHARS + 1_000

interface Answer {
  body: { meta: AnalysisMeta }
  /** Numbers for the log line; never the text itself. */
  pages?: number
  chars?: number
}

/** A valid request for an endpoint, ready to run; or why the body is not one. */
type ParsedRequest =
  | { simulate: Simulation | undefined; run: (providers: Providers) => Promise<Answer> }
  | 'invalid'
  | 'too-long'

interface Route {
  /** The largest body this endpoint accepts, checked before the body is read. */
  maxBytes: number
  /** The per-visitor budget the request counts against; each is sized in request-budget.test.ts. */
  visitorLimit: 'analysis' | 'ocr'
  parse: (payload: unknown) => ParsedRequest
}

/**
 * The endpoints. Each one only parses its body and runs its task; every guard (origin, method,
 * content type, size, rate limits) is shared, in `handle`.
 */
const ROUTES = new Map<string, Route>([
  [
    '/api/analyze',
    {
      maxBytes: MAX_TEXT_BODY_BYTES,
      visitorLimit: 'analysis',
      parse: (payload) => {
        const parsed = analyzeRequestSchema.safeParse(payload)
        if (!parsed.success) {
          // The length rule is the only check on the request as a whole.
          const tooLong = parsed.error.issues.some(
            (issue) => issue.code === 'custom' && issue.path.length === 0,
          )
          return tooLong ? 'too-long' : 'invalid'
        }
        const request = parsed.data
        return {
          simulate: request.simulate,
          run: async (providers) => ({
            body: await analyzeDocument(request, providers),
            pages: request.pages.length,
            chars: request.pages.reduce((sum, page) => sum + page.text.length, 0),
          }),
        }
      },
    },
  ],
  [
    '/api/merge',
    {
      maxBytes: MAX_TEXT_BODY_BYTES,
      visitorLimit: 'analysis',
      parse: (payload) => {
        const parsed = mergeRequestSchema.safeParse(payload)
        if (!parsed.success) {
          const tooLong = parsed.error.issues.some(
            (issue) => issue.code === 'custom' && issue.path.length === 0,
          )
          return tooLong ? 'too-long' : 'invalid'
        }
        const request = parsed.data
        return {
          simulate: request.simulate,
          run: async (providers) => ({ body: await mergeSummaries(request, providers) }),
        }
      },
    },
  ],
  [
    '/api/ocr',
    {
      maxBytes: MAX_OCR_BODY_BYTES,
      visitorLimit: 'ocr',
      parse: (payload) => {
        const parsed = ocrRequestSchema.safeParse(payload)
        if (!parsed.success) {
          const tooLong = parsed.error.issues.some((issue) => issue.code === 'too_big')
          return tooLong ? 'too-long' : 'invalid'
        }
        const request = parsed.data
        return {
          simulate: undefined,
          run: async (providers) => ({ body: await recognizePage(request, providers), pages: 1 }),
        }
      },
    },
  ],
])

interface LogLine {
  requestId: string
  path: string
  status: number
  ms: number
  code?: ApiErrorCode
  provider?: string
  /** Why the fallback answered: quota, timeout or error. */
  fallback?: string
  /** Why each model that did not answer failed, or why a check could not be made: codes only. */
  failures?: string
  attempts?: number
  /** Why the first answer was sent back, by kind: "money", "language", "schema"… */
  retry?: string
  pages?: number
  chars?: number
}

/** One line per request with numbers only: never the document text, the file name or the IP. */
function log(line: LogLine): void {
  console.info(JSON.stringify({ event: 'request', ...line }))
}

async function handle(
  request: Request,
  env: Env,
  requestId: string,
  started: number,
): Promise<Response> {
  const origin = request.headers.get('Origin')
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS)
  const cors = corsHeaders(origin, allowed)
  const { pathname: path } = new URL(request.url)
  const fail = (
    code: ApiErrorCode,
    status: number,
    headers: Record<string, string> = {},
    details: Partial<LogLine> = {},
  ) => {
    log({ requestId, path, status, code, ms: Date.now() - started, ...details })
    return errorResponse(code, status, requestId, { ...cors, ...headers })
  }

  const route = ROUTES.get(path)
  if (!route) return fail('NOT_FOUND', 404)

  // Cheapest checks first. CORS only stops a browser from reading the answer; a simple request
  // (text/plain) would still run this code, so the origin is checked here, before any work.
  if (!origin || !allowed.has(origin)) return fail('ORIGIN_NOT_ALLOWED', 403)
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: preflightHeaders(cors) })
  if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405, { Allow: 'POST, OPTIONS' })
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return fail('UNSUPPORTED_MEDIA_TYPE', 415)
  }
  if (Number(request.headers.get('Content-Length') ?? 0) > route.maxBytes)
    return fail('PAYLOAD_TOO_LARGE', 413)

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const visitorLimiter = route.visitorLimit === 'ocr' ? env.OCR_LIMITER : env.IP_LIMITER
  if (!(await visitorLimiter.limit({ key: `ip:${ip}` })).success) {
    return fail('RATE_LIMITED', 429, { 'Retry-After': '60' })
  }
  const body = await readBodyWithLimit(request, route.maxBytes)
  if (body === null) return fail('PAYLOAD_TOO_LARGE', 413)

  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return fail('BAD_REQUEST', 400)
  }
  const parsed = route.parse(payload)
  if (parsed === 'too-long') return fail('PAYLOAD_TOO_LARGE', 413)
  if (parsed === 'invalid') return fail('BAD_REQUEST', 400)
  if (parsed.simulate === 'rate-limited') return fail('RATE_LIMITED', 429, { 'Retry-After': '60' })
  // The shared minute is spent only by a valid request: one refused above, as junk or as too long,
  // takes nothing from the other visitors. A «Gemini niedostępne» run refused below by its daily
  // cap, or by an unreadable counter, has spent it already.
  if (!(await env.GLOBAL_LIMITER.limit({ key: 'all' })).success)
    return fail('BUSY', 503, { 'Retry-After': '60' })
  if (parsed.simulate === 'gemini-down') {
    const run = await takeGeminiDownRun(env.COUNTERS)
    if (run === 'used-up') return fail('SIMULATION_LIMIT', 429)
    if (run === 'unavailable') {
      return fail('BUSY', 503, { 'Retry-After': '60' }, { failures: 'counter-unavailable' })
    }
  }

  try {
    const answer = await parsed.run({
      primary: geminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL),
      backups: (env.GEMINI_BACKUP_MODELS ?? '')
        .split(',')
        .map((model) => model.trim())
        .filter(Boolean)
        .map((model) => geminiProvider(env.GEMINI_API_KEY, model)),
      fallback: workersAiProvider(env.AI, env.FALLBACK_MODEL),
    })
    log({
      requestId,
      path,
      status: 200,
      ms: Date.now() - started,
      provider: answer.body.meta.provider,
      fallback: answer.body.meta.fallbackReason,
      failures: answer.body.meta.failures?.join(','),
      attempts: answer.body.meta.attempts,
      retry: answer.body.meta.retryReasons?.join(','),
      pages: answer.pages,
      chars: answer.chars,
    })
    return jsonResponse(answer.body, 200, { ...cors, 'X-Request-Id': requestId })
  } catch (error) {
    if (error instanceof AiInvalidError) return fail('AI_INVALID_RESPONSE', 502)
    if (error instanceof AiUnavailableError) {
      const details = { failures: error.failures.join(',') }
      return error.timedOut
        ? fail('AI_TIMEOUT', 504, {}, details)
        : fail('AI_UNAVAILABLE', 503, {}, details)
    }
    throw error
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const started = Date.now()
    const requestId = request.headers.get('cf-ray') ?? crypto.randomUUID()
    try {
      return await handle(request, env, requestId, started)
    } catch (error) {
      // An unexpected failure still gets CORS headers, so the app can show its own message.
      console.error(JSON.stringify({ event: 'unexpected', requestId, error: String(error) }))
      const cors = corsHeaders(
        request.headers.get('Origin'),
        parseAllowedOrigins(env.ALLOWED_ORIGINS),
      )
      return errorResponse('INTERNAL', 500, requestId, cors)
    }
  },
} satisfies ExportedHandler<Env>
