import { z } from 'zod'
import type {
  AnalysisMeta,
  AnalyzeRequest,
  AnalyzeResponse,
  MergeRequest,
  MergeResponse,
  OcrRequest,
  OcrResponse,
  Simulation,
} from '../../shared/api'
import {
  extractionSchema,
  mergedSummarySchema,
  ocrSchema,
  type Extraction,
  type MergedSummary,
} from '../../shared/extraction-schema'
import type { FallbackReason } from '../../shared/analysis-schema'
import { withoutInjectionLines } from '../../shared/injection'
import { DATE_WORD_LANGUAGES, invalidDateWords } from '../../shared/dates'
import { moneyMentions } from '../../shared/money'
import { parseModelJson } from './model-json'
import {
  buildMergePrompt,
  buildOcrPrompt,
  buildPrompt,
  PROMPT_VERSION,
  retryPart,
  type Prompt,
} from './prompt'
import { ProviderError, type ModelProvider } from './providers'

/**
 * Gemini answers the test contract well inside the brief's 30 seconds. When it is down, the
 * fallback model can need 20 to 35 seconds; a late result beats an error, so the whole request
 * may take up to 50 seconds before it gives up.
 */
const DEADLINE_MS = 50_000
/** Gemini gets this long, its second try included, before the fallback model takes over. */
const PRIMARY_TIMEOUT_MS = 20_000
/**
 * Google's advice for these statuses is to wait and try again: an overloaded model (503, the one
 * seen on the live demo) or a per-minute quota (429) usually clears within seconds.
 */
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 503, 504])
const PRIMARY_RETRY_DELAY_MS = 2_000
/** A retry that cannot finish in this time is not started. */
const MIN_ATTEMPT_MS = 5_000
const MAX_ISSUES = 15

/** The model answered twice and both answers failed validation. */
export class AiInvalidError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super('The model gave no valid answer')
    this.name = 'AiInvalidError'
    this.issues = issues
  }
}

/** No model answered: both providers failed. `timedOut` tells a timeout from an outage. */
export class AiUnavailableError extends Error {
  readonly timedOut: boolean
  /** Why each provider failed, as codes only (see failureCode), for the log line. */
  readonly failures: string[]

  constructor(timedOut: boolean, cause: unknown, failures: string[]) {
    super('No model answered', { cause })
    this.name = 'AiUnavailableError'
    this.timedOut = timedOut
    this.failures = failures
  }
}

export interface Providers {
  primary: ModelProvider
  /** Absent where no other model can do the task: only Gemini reads images. */
  fallback?: ModelProvider
  /** The pause before Gemini's second try; tests set it to 0. */
  retryDelayMs?: number
}

type Checked<T> = { ok: true; value: T } | { ok: false; issues: string[] }

const schemaIssues = (error: z.ZodError) =>
  error.issues
    .slice(0, MAX_ISSUES)
    .map((issue) => `${issue.path.join('.') || 'answer'}: ${issue.message}`)

/** Schema first, then the checks a schema cannot express. */
function checkExtraction(value: unknown, documentMoney: ReadonlySet<string>): Checked<Extraction> {
  const parsed = extractionSchema.safeParse(value)
  if (!parsed.success) return { ok: false, issues: schemaIssues(parsed.error) }

  const extraction = parsed.data
  const issues: string[] = []
  if (!/^[a-z]{2}$/.test(extraction.language)) {
    issues.push('language: must be a lowercase ISO 639-1 code such as "pl"')
  }
  if (
    extraction.documentDate !== null &&
    !z.iso.date().safeParse(extraction.documentDate).success
  ) {
    issues.push('documentDate: must be a real day written as YYYY-MM-DD')
  }
  for (const sentence of ungroundedProse(extraction, documentMoney)) {
    issues.push(`this sentence states an amount the document does not contain: "${sentence}"`)
  }
  issues.push(...misspelledDates(extraction, extraction.language))
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: extraction }
}

/** Dates in the summary or key points whose month word is no month; only for known languages. */
function misspelledDates(
  { summarySentences, keyPoints }: MergedSummary,
  language: string,
): string[] {
  if (!DATE_WORD_LANGUAGES.has(language)) return []
  return [...summarySentences, ...keyPoints]
    .flatMap(invalidDateWords)
    .map(
      (phrase) => `this date has no valid month name: "${phrase}"; write dates as the input does`,
    )
}

/** The merged summary of a long document may name only money that its parts name. */
function checkMergedSummary(
  value: unknown,
  partsMoney: ReadonlySet<string>,
  language: string,
): Checked<MergedSummary> {
  const parsed = mergedSummarySchema.safeParse(value)
  if (!parsed.success) return { ok: false, issues: schemaIssues(parsed.error) }

  const issues = [
    ...ungroundedProse(parsed.data, partsMoney).map(
      (sentence) => `this sentence states an amount the parts do not contain: "${sentence}"`,
    ),
    ...misspelledDates(parsed.data, language),
  ]
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: parsed.data }
}

/** Summary sentences and key points that name money the source text never states. */
export function ungroundedProse(
  { summarySentences, keyPoints }: MergedSummary,
  sourceMoney: ReadonlySet<string>,
): string[] {
  return [...summarySentences, ...keyPoints].filter((sentence) =>
    [...moneyMentions(sentence)].some((money) => !sourceMoney.has(money)),
  )
}

/** The diagnostics panel's faults, applied to the real answer of a real model. */
function applySimulation(
  answer: string,
  simulate: Simulation | undefined,
  attempt: number,
): string {
  if (simulate === 'repairable-json' && attempt === 1) {
    return `\`\`\`json\n${answer}\n\`\`\`\nGotowe.`
  }
  const breakAnswer =
    (simulate === 'invalid-then-valid' && attempt === 1) || simulate === 'invalid-twice'
  if (!breakAnswer) return answer
  const parsed = parseModelJson(answer)
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return answer
  const withoutSummary = { ...(parsed.value as Record<string, unknown>) }
  delete withoutSummary.summarySentences
  return JSON.stringify(withoutSummary)
}

function isTimeout(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === 'TimeoutError') ||
    (error instanceof ProviderError &&
      error.cause instanceof Error &&
      error.cause.name === 'TimeoutError')
  )
}

/**
 * Why a provider gave no answer, as a short code that is safe to log: `timeout`, `http-429` (an
 * HTTP status from Gemini), `ai-4006` (a Workers AI error number) or `error`. Never the provider's
 * message, which could echo the document.
 */
export function failureCode(error: unknown): string {
  if (isTimeout(error)) return 'timeout'
  if (error instanceof ProviderError && error.status !== null) return `http-${String(error.status)}`
  const cause = error instanceof ProviderError ? error.cause : error
  // Workers AI errors start with their number: "4006: you have used up…", "AiError: 5007: …".
  const number =
    cause instanceof Error ? /^(?:[A-Za-z]*Error:\s*)?(\d{4}):/.exec(cause.message)?.[1] : undefined
  return number ? `ai-${number}` : 'error'
}

/** What the app is told about a switch to the fallback model. */
function fallbackReason(code: string): FallbackReason {
  if (code === 'timeout') return 'timeout'
  return code === 'http-429' ? 'quota' : 'error'
}

/**
 * Asks the current provider; if it does not answer at all (an HTTP error, a quota, a blocked
 * region, a timeout), the fallback gets the same request. Bad content is not a reason to switch:
 * that is what the retry is for.
 */
async function generate(
  current: ModelProvider,
  providers: Providers,
  prompt: Prompt,
  timeLeft: () => number,
): Promise<{ text: string; provider: ModelProvider; fallbackReason?: FallbackReason }> {
  try {
    const text =
      current === providers.primary
        ? await askPrimary(providers, prompt, timeLeft)
        : await current.generate(prompt, AbortSignal.timeout(timeLeft()))
    return { text, provider: current }
  } catch (error) {
    const primaryFailure = failureCode(error)
    const { fallback } = providers
    if (!fallback || current === fallback) {
      throw new AiUnavailableError(isTimeout(error), error, [primaryFailure])
    }
    try {
      const text = await fallback.generate(prompt, AbortSignal.timeout(timeLeft()))
      return { text, provider: fallback, fallbackReason: fallbackReason(primaryFailure) }
    } catch (fallbackError) {
      throw new AiUnavailableError(isTimeout(fallbackError), fallbackError, [
        primaryFailure,
        failureCode(fallbackError),
      ])
    }
  }
}

const isRetryable = (error: unknown) =>
  error instanceof ProviderError && error.status !== null && RETRYABLE_STATUSES.has(error.status)

/**
 * Gemini, with one more try after a short pause when Google answers with a status it advises to
 * retry. Both tries share Gemini's time, so the fallback model still gets the rest of it.
 */
async function askPrimary(
  providers: Providers,
  prompt: Prompt,
  timeLeft: () => number,
): Promise<string> {
  const stopAt = Math.max(timeLeft() - PRIMARY_TIMEOUT_MS, 0)
  const primaryLeft = () => timeLeft() - stopAt
  try {
    return await providers.primary.generate(prompt, AbortSignal.timeout(primaryLeft()))
  } catch (error) {
    const delay = providers.retryDelayMs ?? PRIMARY_RETRY_DELAY_MS
    if (!isRetryable(error) || primaryLeft() < delay + MIN_ATTEMPT_MS) throw error
    await new Promise((resolve) => setTimeout(resolve, delay))
    return await providers.primary.generate(prompt, AbortSignal.timeout(primaryLeft()))
  }
}

/** One question to the model: what to ask, and how to check an answer. */
interface ModelTask<T> {
  prompt: Prompt
  nonce: string
  simulate: Simulation | undefined
  check: (value: unknown) => Checked<T>
  /**
   * The weaker check for the second and last answer. The app checks every amount and date against
   * the document anyway and warns about prose figures it cannot find there, so a schema-valid
   * answer is better than an error.
   */
  lastChance: (value: unknown) => T | null
}

/**
 * Up to two answers from the model. An answer is parsed (with cheap repairs), validated against
 * the schema and checked for invented figures. A failed first answer is sent back once with the
 * list of problems; if the second one still fails, the request fails.
 */
async function askModel<T>(
  task: ModelTask<T>,
  providers: Providers,
  now: () => number,
): Promise<{ value: T; meta: AnalysisMeta }> {
  const started = now()
  const timeLeft = () => DEADLINE_MS - (now() - started)
  let reason: FallbackReason | undefined
  const metaFor = (provider: ModelProvider, attempts: number, repairs: string[]) => ({
    provider: provider.name,
    model: provider.model,
    ...(reason ? { fallbackReason: reason } : {}),
    attempts,
    repairs,
    durationMs: now() - started,
    promptVersion: PROMPT_VERSION,
  })

  let provider =
    task.simulate === 'primary-down' && providers.fallback ? providers.fallback : providers.primary
  const repairs: string[] = []
  let previousAnswer = ''
  let issues: string[] = []

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt === 2 && timeLeft() < MIN_ATTEMPT_MS) break

    const prompt =
      attempt === 1
        ? task.prompt
        : {
            ...task.prompt,
            parts: [...task.prompt.parts, retryPart(previousAnswer, issues, task.nonce)],
          }
    const answer = await generate(provider, providers, prompt, timeLeft)
    provider = answer.provider
    reason = answer.fallbackReason ?? reason

    const text = applySimulation(answer.text, task.simulate, attempt)
    const parsed = parseModelJson(text)
    repairs.push(...parsed.repairs)
    const checked = parsed.ok
      ? task.check(parsed.value)
      : { ok: false as const, issues: ['the answer is not a valid JSON object'] }

    if (checked.ok) return { value: checked.value, meta: metaFor(provider, attempt, repairs) }

    if (attempt === 2 && parsed.ok) {
      const accepted = task.lastChance(parsed.value)
      if (accepted !== null) return { value: accepted, meta: metaFor(provider, attempt, repairs) }
    }

    previousAnswer = text
    issues = checked.issues
  }

  throw new AiInvalidError(issues)
}

const newNonce = () => crypto.randomUUID().slice(0, 8)

/** The analysis of a document, or of one part of a long one. */
export async function analyzeDocument(
  request: AnalyzeRequest,
  providers: Providers,
  now: () => number = Date.now,
): Promise<AnalyzeResponse> {
  const nonce = newNonce()
  const documentMoney = moneyMentions(
    withoutInjectionLines(request.pages.map((page) => page.text).join('\n')),
  )
  const { value, meta } = await askModel(
    {
      prompt: buildPrompt(request, nonce),
      nonce,
      simulate: request.simulate,
      check: (answer) => checkExtraction(answer, documentMoney),
      lastChance: (answer) => {
        const parsed = extractionSchema.safeParse(answer)
        return parsed.success && /^[a-z]{2}$/.test(parsed.data.language) ? parsed.data : null
      },
    },
    providers,
    now,
  )
  return { extraction: value, meta }
}

/** One summary of a long document, from the summaries of its parts (F-08). */
export async function mergeSummaries(
  request: MergeRequest,
  providers: Providers,
  now: () => number = Date.now,
): Promise<MergeResponse> {
  const nonce = newNonce()
  const partsMoney = moneyMentions(
    request.parts.flatMap((part) => [...part.summarySentences, ...part.keyPoints]).join('\n'),
  )
  const { value, meta } = await askModel(
    {
      prompt: buildMergePrompt(request, nonce),
      nonce,
      simulate: request.simulate,
      check: (answer) => checkMergedSummary(answer, partsMoney, request.language),
      lastChance: (answer) => mergedSummarySchema.safeParse(answer).data ?? null,
    },
    providers,
    now,
  )
  return { merged: value, meta }
}

/** The text of one scanned page, read by Gemini from its image (F-10). Only Gemini reads images. */
export async function recognizePage(
  request: OcrRequest,
  providers: Providers,
  now: () => number = Date.now,
): Promise<OcrResponse> {
  const nonce = newNonce()
  const read = (answer: unknown) => ocrSchema.safeParse(answer).data ?? null
  const { value, meta } = await askModel(
    {
      prompt: buildOcrPrompt(request),
      nonce,
      simulate: undefined,
      check: (answer) => {
        const text = read(answer)
        return text ? { ok: true, value: text } : { ok: false, issues: ['text: expected a string'] }
      },
      lastChance: read,
    },
    { primary: providers.primary, retryDelayMs: providers.retryDelayMs },
    now,
  )
  return { text: value.text, meta }
}
