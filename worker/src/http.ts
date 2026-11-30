import type { ApiErrorCode } from '../../shared/api'

/** Headers every API response carries (OWASP REST Security Cheat Sheet). */
const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
}

export function parseAllowedOrigins(list: string): ReadonlySet<string> {
  return new Set(
    list
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
}

/**
 * CORS headers for one response. The origin is compared exactly, as a set member: a prefix or
 * a substring check would also let in "https://user.github.io.evil.example". Every response gets
 * them, errors included, or the app could not read the status of a 429 and explain it.
 */
export function corsHeaders(
  origin: string | null,
  allowed: ReadonlySet<string>,
): Record<string, string> {
  if (!origin || !allowed.has(origin)) return { Vary: 'Origin' }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Expose-Headers': 'Retry-After, X-Request-Id',
    Vary: 'Origin',
  }
}

export function preflightHeaders(cors: Record<string, string>): Record<string, string> {
  return {
    ...cors,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  }
}

export function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SECURITY_HEADERS, ...headers },
  })
}

/** Errors carry a stable code and the request id, never a stack trace or a provider's message. */
export function errorResponse(
  code: ApiErrorCode,
  status: number,
  requestId: string,
  headers: Record<string, string> = {},
): Response {
  return jsonResponse({ error: { code, requestId } }, status, {
    'X-Request-Id': requestId,
    ...headers,
  })
}

/**
 * Reads the body but stops past `limit` bytes. Content-Length can be missing (a chunked upload),
 * so the bytes are counted while they arrive. Returns null when the body is too large.
 */
export async function readBodyWithLimit(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return ''
  // The Workers types leave the stream's chunk type open; a request body is always bytes.
  const reader = request.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}
