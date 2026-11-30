import { analyzeRequestSchema, MAX_DOCUMENT_CHARS, type ApiErrorCode } from '../../shared/api'
import { AiInvalidError, AiUnavailableError, analyzeDocument } from './analyze'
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

/** The JSON body of the longest allowed document: Polish letters take two bytes in UTF-8. */
const MAX_BODY_BYTES = MAX_DOCUMENT_CHARS * 3

interface LogLine {
  requestId: string
  status: number
  ms: number
  code?: ApiErrorCode
  provider?: string
  attempts?: number
  pages?: number
  chars?: number
}

/** One line per request with numbers only: never the document text, the file name or the IP. */
function log(line: LogLine): void {
  console.info(JSON.stringify({ event: 'analyze', ...line }))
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
  const fail = (code: ApiErrorCode, status: number, headers: Record<string, string> = {}) => {
    log({ requestId, status, code, ms: Date.now() - started })
    return errorResponse(code, status, requestId, { ...cors, ...headers })
  }

  const { pathname } = new URL(request.url)
  if (pathname !== '/api/analyze') return fail('NOT_FOUND', 404)

  // Cheapest checks first. CORS only stops a browser from reading the answer; a simple request
  // (text/plain) would still run this code, so the origin is checked here, before any work.
  if (!origin || !allowed.has(origin)) return fail('ORIGIN_NOT_ALLOWED', 403)
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: preflightHeaders(cors) })
  if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405, { Allow: 'POST, OPTIONS' })
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return fail('UNSUPPORTED_MEDIA_TYPE', 415)
  }
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES)
    return fail('PAYLOAD_TOO_LARGE', 413)

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  if (!(await env.IP_LIMITER.limit({ key: `ip:${ip}` })).success) {
    return fail('RATE_LIMITED', 429, { 'Retry-After': '60' })
  }
  if (!(await env.GLOBAL_LIMITER.limit({ key: 'all' })).success)
    return fail('BUSY', 503, { 'Retry-After': '60' })

  const body = await readBodyWithLimit(request, MAX_BODY_BYTES)
  if (body === null) return fail('PAYLOAD_TOO_LARGE', 413)

  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return fail('BAD_REQUEST', 400)
  }
  const parsed = analyzeRequestSchema.safeParse(payload)
  if (!parsed.success) {
    const tooLong = parsed.error.issues.some((issue) => issue.code === 'custom')
    return tooLong ? fail('PAYLOAD_TOO_LARGE', 413) : fail('BAD_REQUEST', 400)
  }
  if (parsed.data.simulate === 'rate-limited')
    return fail('RATE_LIMITED', 429, { 'Retry-After': '60' })

  try {
    const result = await analyzeDocument(parsed.data, {
      primary: geminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL),
      fallback: workersAiProvider(env.AI, env.FALLBACK_MODEL),
    })
    log({
      requestId,
      status: 200,
      ms: Date.now() - started,
      provider: result.meta.provider,
      attempts: result.meta.attempts,
      pages: parsed.data.pageCount,
      chars: parsed.data.pages.reduce((sum, page) => sum + page.text.length, 0),
    })
    return jsonResponse(result, 200, { ...cors, 'X-Request-Id': requestId })
  } catch (error) {
    if (error instanceof AiInvalidError) return fail('AI_INVALID_RESPONSE', 502)
    if (error instanceof AiUnavailableError) {
      return error.timedOut ? fail('AI_TIMEOUT', 504) : fail('AI_UNAVAILABLE', 503)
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
