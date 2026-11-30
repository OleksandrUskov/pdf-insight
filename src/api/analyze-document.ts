import {
  analyzeResponseSchema,
  apiErrorSchema,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type ApiErrorCode,
} from '../../shared/api'

/** The only code that talks to the backend. The address comes from VITE_API_URL at build time. */

/** Longer than the Worker's own 27-second deadline, so the Worker's answer always arrives first. */
const REQUEST_TIMEOUT_MS = 35_000

/** Faults the diagnostics panel can trigger without the server: what a lost connection looks like. */
export const CLIENT_FAULTS = ['network-error', 'timeout'] as const
export type ClientFault = (typeof CLIENT_FAULTS)[number]

export type ApiProblem = ApiErrorCode | 'NO_API_URL' | 'NETWORK' | 'TIMEOUT' | 'INVALID_RESPONSE'

export class ApiError extends Error {
  readonly problem: ApiProblem

  constructor(problem: ApiProblem, options?: ErrorOptions) {
    super(`Analysis request failed: ${problem}`, options)
    this.name = 'ApiError'
    this.problem = problem
  }
}

export async function requestAnalysis(
  request: AnalyzeRequest,
  clientFault?: ClientFault,
): Promise<AnalyzeResponse> {
  const baseUrl = import.meta.env.VITE_API_URL
  if (!baseUrl) throw new ApiError('NO_API_URL')
  if (clientFault === 'network-error') throw new ApiError('NETWORK')
  if (clientFault === 'timeout') throw new ApiError('TIMEOUT')

  let response: Response
  try {
    response = await fetch(new URL('/api/analyze', baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
    throw new ApiError(timedOut ? 'TIMEOUT' : 'NETWORK', { cause: error })
  }

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(body)
    throw new ApiError(parsed.success ? parsed.data.error.code : 'INTERNAL')
  }

  // The answer is validated here too: the app trusts the shape of nothing it did not produce.
  const parsed = analyzeResponseSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('INVALID_RESPONSE', { cause: parsed.error })
  return parsed.data
}
