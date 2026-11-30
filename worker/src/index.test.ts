import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GEMINI_DOWN_PER_DAY, MAX_OCR_IMAGE_CHARS, MAX_REQUEST_CHARS } from '../../shared/api'
import type { Env } from './env'
import worker from './index'
import { fakeCounters } from './test/fake-counters'

const ORIGIN = 'https://oleksandruskov.github.io'

const merged = {
  summarySentences: [
    'Umowa serwisowa została zawarta 1 września 2026 r.',
    'Opłata wynosi 12 500,00 zł netto.',
    'Aneks zmienia termin płatności.',
  ],
  keyPoints: ['Umowa serwisowa', 'Opłata 12 500,00 zł netto', 'Aneks do umowy'],
}

const mergeBody = {
  language: 'pl',
  parts: [
    { summarySentences: ['Umowa serwisowa zawarta 1 września 2026 r.'], keyPoints: [] },
    {
      summarySentences: ['Opłata wynosi 12 500,00 zł netto. Aneks zmienia termin.'],
      keyPoints: [],
    },
  ],
}

const limiter = (success: boolean) => ({ limit: vi.fn(() => Promise.resolve({ success })) })

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    GEMINI_API_KEY: 'test-key',
    GEMINI_MODEL: 'gemini-test',
    FALLBACK_MODEL: '@cf/meta/test',
    ALLOWED_ORIGINS: ORIGIN,
    AI: { run: vi.fn(() => Promise.reject(new Error('unused'))) } as unknown as Ai,
    IP_LIMITER: limiter(true),
    OCR_LIMITER: limiter(true),
    GLOBAL_LIMITER: limiter(true),
    COUNTERS: fakeCounters().kv,
    ...overrides,
  }
}

/** What the Workers runtime hands to `fetch`: a Request with Cloudflare's incoming properties. */
type IncomingRequest = Parameters<typeof worker.fetch>[0]

function request(path: string, init: RequestInit): IncomingRequest {
  return new Request(`https://pdf-insight-api.example${path}`, init) as IncomingRequest
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): IncomingRequest {
  return request(path, {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

const call = (incoming: IncomingRequest, env: Env = makeEnv()) => worker.fetch(incoming, env)

const errorCode = async (response: Response) =>
  (await response.json<{ error: { code: string } }>()).error.code

/** Gemini's REST answer carrying the given JSON as the model's text. */
function geminiAnswer(value: unknown): Response {
  const text = JSON.stringify(value)
  return new Response(
    JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

const gemini = vi.fn(() => Promise.resolve(geminiAnswer(merged)))

beforeEach(() => {
  vi.stubGlobal('fetch', gemini)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  gemini.mockClear()
})

describe('the Worker', () => {
  it('knows only its three endpoints', async () => {
    const response = await call(post('/api/other', mergeBody))

    expect(response.status).toBe(404)
  })

  it('refuses another website before any work, without calling a model', async () => {
    const response = await call(post('/api/merge', mergeBody, { Origin: 'https://evil.example' }))

    expect(response.status).toBe(403)
    expect(await errorCode(response)).toBe('ORIGIN_NOT_ALLOWED')
    expect(gemini).not.toHaveBeenCalled()
  })

  it('answers the preflight of the demo for every endpoint', async () => {
    for (const path of ['/api/analyze', '/api/merge', '/api/ocr']) {
      const response = await call(request(path, { method: 'OPTIONS', headers: { Origin: ORIGIN } }))
      expect(response.status).toBe(204)
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    }
  })

  it('accepts JSON only', async () => {
    const response = await call(post('/api/merge', 'hello', { 'Content-Type': 'text/plain' }))

    expect(response.status).toBe(415)
  })

  it('refuses a merge of fewer than two parts as a bad request', async () => {
    const response = await call(post('/api/merge', { ...mergeBody, parts: [mergeBody.parts[0]] }))

    expect(response.status).toBe(400)
    expect(await errorCode(response)).toBe('BAD_REQUEST')
  })

  it('refuses a text longer than one request may carry', async () => {
    const text = 'a'.repeat(MAX_REQUEST_CHARS + 1)
    const response = await call(
      post('/api/analyze', { pageCount: 1, pages: [{ page: 1, text, source: 'text' }] }),
    )

    expect(response.status).toBe(413)
  })

  it('tells a wrong part number from a text that is too long', async () => {
    const response = await call(
      post('/api/analyze', {
        pageCount: 2,
        pages: [{ page: 1, text: 'Umowa', source: 'text' }],
        part: { index: 3, count: 2 },
      }),
    )

    expect(response.status).toBe(400)
  })

  it('answers 429 with Retry-After when the visitor is over the limit', async () => {
    const env = makeEnv({ IP_LIMITER: limiter(false) })

    const response = await call(post('/api/merge', mergeBody), env)

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(gemini).not.toHaveBeenCalled()
  })

  it('simulates the rate limit when the diagnostics panel asks for it', async () => {
    const response = await call(post('/api/merge', { ...mergeBody, simulate: 'rate-limited' }))

    expect(response.status).toBe(429)
    expect(gemini).not.toHaveBeenCalled()
  })

  describe('the simulation that sends a request straight to Workers AI', () => {
    const today = 'simulation:gemini-down:2026-11-30'
    const geminiDown = { ...mergeBody, simulate: 'gemini-down' }

    function workersAi() {
      const run = vi.fn(() => Promise.reject(new Error('unused')))
      return { run, binding: { run } as unknown as Ai }
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T12:00:00Z') })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it(`runs ${String(GEMINI_DOWN_PER_DAY)} times a day, then answers without calling a model`, async () => {
      const ai = workersAi()
      const env = makeEnv({
        AI: ai.binding,
        COUNTERS: fakeCounters({ [today]: String(GEMINI_DOWN_PER_DAY) }).kv,
      })

      const response = await call(post('/api/merge', geminiDown), env)

      expect(response.status).toBe(429)
      expect(await errorCode(response)).toBe('SIMULATION_LIMIT')
      expect(ai.run).not.toHaveBeenCalled()
      expect(gemini).not.toHaveBeenCalled()
    })

    it('counts a run it lets through, and sends it to Workers AI only', async () => {
      const ai = workersAi()
      const counters = fakeCounters({ [today]: String(GEMINI_DOWN_PER_DAY - 1) })

      await call(post('/api/merge', geminiDown), makeEnv({ AI: ai.binding, COUNTERS: counters.kv }))

      expect(counters.store.get(today)).toBe(String(GEMINI_DOWN_PER_DAY))
      expect(ai.run).toHaveBeenCalled()
      expect(gemini).not.toHaveBeenCalled()
    })

    it('does not run when the count cannot be read, and logs why', async () => {
      const ai = workersAi()
      const counters = fakeCounters()
      counters.get.mockRejectedValueOnce(new Error('KV GET failed: 500'))

      const response = await call(
        post('/api/merge', geminiDown),
        makeEnv({ AI: ai.binding, COUNTERS: counters.kv }),
      )

      expect(response.status).toBe(503)
      expect(await errorCode(response)).toBe('BUSY')
      expect(ai.run).not.toHaveBeenCalled()
      const logged = vi.mocked(console.info).mock.calls.flat().join(' ')
      expect(logged).toContain('"failures":"counter-unavailable"')
    })

    it('leaves the count alone for every other request', async () => {
      const counters = fakeCounters()
      const env = makeEnv({ COUNTERS: counters.kv })

      await call(post('/api/merge', mergeBody), env)
      await call(post('/api/merge', { ...mergeBody, simulate: 'primary-down' }), env)

      expect(counters.get).not.toHaveBeenCalled()
      expect(counters.put).not.toHaveBeenCalled()
    })
  })

  it('merges the parts with Gemini, the key in a header, and answers the demo', async () => {
    const response = await call(post('/api/merge', mergeBody))

    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    const body = await response.json<{ merged: unknown; meta: { provider: string } }>()
    expect(body.merged).toEqual(merged)
    expect(body.meta.provider).toBe('gemini')

    const [url, init] = gemini.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).not.toContain('test-key')
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe('test-key')
  })

  it('does not wait out a pause Google asks for that does not fit, and says why it failed', async () => {
    gemini.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }],
          },
        }),
        { status: 429 },
      ),
    )

    const response = await call(post('/api/merge', mergeBody))

    expect(response.status).toBe(503)
    expect(gemini).toHaveBeenCalledOnce()
    const logged = vi.mocked(console.info).mock.calls.flat().join(' ')
    expect(logged).toContain('"failures":"http-429,error"')
  })

  it('logs numbers only, never the text it was sent nor the visitor’s IP address', async () => {
    const visitor = { 'CF-Connecting-IP': '203.0.113.9' }
    await call(post('/api/merge', mergeBody, visitor))
    await call(post('/api/merge', { language: 'pl', parts: [] }, visitor))

    const logged = vi.mocked(console.info).mock.calls.flat().join(' ')
    expect(logged).toContain('"status":200')
    expect(logged).toContain('"status":400')
    expect(logged).not.toContain('Umowa serwisowa')
    expect(logged).not.toContain(ORIGIN)
    expect(logged).not.toContain('203.0.113.9')
  })

  describe('/api/ocr', () => {
    const ocrBody = { page: 11, mimeType: 'image/jpeg', image: 'aGVsbG8=' }

    it('reads a page image with Gemini, sending the image inline', async () => {
      gemini.mockResolvedValueOnce(geminiAnswer({ text: 'ANEKS NR 1' }))

      const response = await call(post('/api/ocr', ocrBody))

      expect(response.status).toBe(200)
      expect((await response.json<{ text: string }>()).text).toBe('ANEKS NR 1')
      const [, init] = gemini.mock.calls[0] as unknown as [string, RequestInit]
      const sentBody = typeof init.body === 'string' ? init.body : ''
      expect(sentBody).toContain('"inlineData":{"mimeType":"image/jpeg","data":"aGVsbG8="}')
    })

    it('refuses an image over the limit as too large', async () => {
      const response = await call(
        post('/api/ocr', { ...ocrBody, image: 'A'.repeat(MAX_OCR_IMAGE_CHARS + 4) }),
      )

      expect(response.status).toBe(413)
      expect(gemini).not.toHaveBeenCalled()
    })

    it('refuses what is not a base64 JPEG as a bad request', async () => {
      for (const body of [
        { ...ocrBody, image: '<script>' },
        { ...ocrBody, mimeType: 'image/svg+xml' },
      ]) {
        const response = await call(post('/api/ocr', body))
        expect(response.status).toBe(400)
      }
      expect(gemini).not.toHaveBeenCalled()
    })
  })
})

describe('the guards', () => {
  const ocrBody = { page: 11, mimeType: 'image/jpeg', image: 'aGVsbG8=' }

  it("spends no one else's share of the minute on a request refused as junk", async () => {
    const shared = limiter(true)

    const response = await call(post('/api/analyze', {}), makeEnv({ GLOBAL_LIMITER: shared }))

    expect(response.status).toBe(400)
    expect(shared.limit).not.toHaveBeenCalled()
  })

  it('turns everyone away while the global limit is reached, before any model is asked', async () => {
    const response = await call(
      post('/api/merge', mergeBody),
      makeEnv({ GLOBAL_LIMITER: limiter(false) }),
    )

    expect(response.status).toBe(503)
    expect(await errorCode(response)).toBe('BUSY')
    expect(gemini).not.toHaveBeenCalled()
  })

  it('refuses a body declared larger than the endpoint takes, before reading it', async () => {
    const declared = String(MAX_REQUEST_CHARS * 3 + 1)

    const response = await call(post('/api/merge', mergeBody, { 'Content-Length': declared }))

    expect(response.status).toBe(413)
    expect(gemini).not.toHaveBeenCalled()
  })

  it('refuses a body that grows past the cap while it is read, with no length declared', async () => {
    const chunk = new TextEncoder().encode('a'.repeat(50_000))
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(chunk)
        controller.enqueue(chunk)
        controller.close()
      },
    })
    const init = {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body,
      duplex: 'half',
    }

    const response = await call(request('/api/merge', init))

    expect(response.status).toBe(413)
    expect(gemini).not.toHaveBeenCalled()
  })

  it('counts each visitor by the address Cloudflare reports', async () => {
    const visitors = limiter(true)

    await call(
      post('/api/merge', mergeBody, { 'CF-Connecting-IP': '203.0.113.7' }),
      makeEnv({ IP_LIMITER: visitors }),
    )

    expect(visitors.limit).toHaveBeenCalledWith({ key: 'ip:203.0.113.7' })
  })

  it('counts pages read by OCR against their own budget, not the analyses one', async () => {
    gemini.mockResolvedValueOnce(geminiAnswer({ text: 'ANEKS NR 1' }))

    const read = await call(
      post('/api/ocr', ocrBody),
      makeEnv({ IP_LIMITER: limiter(false), OCR_LIMITER: limiter(true) }),
    )
    const refused = await call(post('/api/ocr', ocrBody), makeEnv({ OCR_LIMITER: limiter(false) }))

    expect(read.status).toBe(200)
    expect(refused.status).toBe(429)
  })

  it('sends the headers that keep a browser from sniffing or caching an answer', async () => {
    const response = await call(post('/api/merge', mergeBody))

    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(response.headers.get('Content-Security-Policy')).toBeTruthy()
  })

  it('refuses a merge longer than one request may carry', async () => {
    const part = {
      summarySentences: Array<string>(5).fill('a'.repeat(1000)),
      keyPoints: Array<string>(7).fill('b'.repeat(500)),
    }

    const response = await call(
      post('/api/merge', { language: 'pl', parts: Array<typeof part>(6).fill(part) }),
    )

    expect(response.status).toBe(413)
    expect(gemini).not.toHaveBeenCalled()
  })

  it('asks the backup Gemini model the configuration names, and logs why the first failed', async () => {
    gemini.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT' } }), {
        status: 400,
      }),
    )

    const response = await call(
      post('/api/merge', mergeBody),
      makeEnv({ GEMINI_BACKUP_MODELS: 'gemini-backup' }),
    )

    expect(response.status).toBe(200)
    const urls = (gemini.mock.calls as unknown as [string, RequestInit][]).map(([url]) => url)
    expect(urls[1]).toContain('gemini-backup')
    const logged = vi.mocked(console.info).mock.calls.flat().join(' ')
    expect(logged).toContain('"failures":"http-400"')
  })
})
