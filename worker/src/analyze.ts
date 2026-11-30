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
import { DATE_WORD_LANGUAGES, invalidDateWords, parseDate } from '../../shared/dates'
import { bareFigures, moneyGrounded, moneyMentions } from '../../shared/money'
import { parseModelJson } from './model-json'
import { proseInOtherLanguage } from './prose-language'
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
 * fallback model needs 23 to 38 seconds (decision 0003); a late result beats an error, so the
 * whole request may take up to 50 seconds before it gives up. An outage that Gemini reports with
 * an error leaves the fallback nearly all of that time. When both Gemini models hang until their
 * own limits run out, 20 s and then 15 s, the fallback has 15 s left, usually too little.
 */
const DEADLINE_MS = 50_000
/** The primary Gemini model gets this long, its retries included; then the next model is asked. */
const PRIMARY_TIMEOUT_MS = 20_000
/**
 * Google's advice for these statuses is to wait and try again: an overloaded model (503, the one
 * seen on the live demo) or a per-minute quota (429) often clears within seconds.
 */
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 503, 504])
/**
 * Retries per Gemini model, with exponential backoff and full jitter: a random pause of up to 1 s,
 * then up to 2 s, so that many clients do not retry in step. A pause Google asks for that does not
 * fit the model's time is not waited out: the next model in the chain is asked at once.
 */
const MAX_RETRIES = 2
const RETRY_BASE_DELAY_MS = 1_000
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

/** Every model in the chain failed. `timedOut` tells a timeout from an outage. */
export class AiUnavailableError extends Error {
  readonly timedOut: boolean
  /** Why each model failed, as codes only (see failureCode), for the log line. */
  readonly failures: string[]

  constructor(timedOut: boolean, cause: unknown, failures: string[]) {
    super('No model answered', { cause })
    this.name = 'AiUnavailableError'
    this.timedOut = timedOut
    this.failures = failures
  }
}

/**
 * The models to ask, in order: the main Gemini model, other Gemini models with their own quotas and
 * capacity, and Workers AI. Only the main one is required.
 */
export interface Providers {
  primary: ModelProvider
  /** Other Gemini models, asked in this order when the main one gives no answer. */
  backups?: ModelProvider[]
  /** Absent where no other model can do the task: only Gemini reads images. */
  fallback?: ModelProvider
  /** The base of the pause between retries; tests set it to 0. */
  retryDelayMs?: number
}

/** The kind of a problem in an answer: what the log line and the result's meta report. */
export type IssueKind =
  'json' | 'schema' | 'language-code' | 'language' | 'money' | 'date-word' | 'calendar-date'

/** A problem in an answer: its kind, and the line sent back to the model with the retry. */
interface Issue {
  kind: IssueKind
  text: string
}

type Checked<T> = { ok: true; value: T } | { ok: false; issues: Issue[] }

const schemaIssues = (error: z.ZodError): Issue[] =>
  error.issues.slice(0, MAX_ISSUES).map((issue) => ({
    kind: 'schema',
    text: `${issue.path.join('.') || 'answer'}: ${issue.message}`,
  }))

/**
 * The model's own words quoted back in a retry are cut short: text the document talked the model
 * into copying must not fill the part of the retry written in the app's own voice.
 */
const MAX_QUOTED_CHARS = 160
const quotedBack = (text: string) =>
  text.length > MAX_QUOTED_CHARS ? `${text.slice(0, MAX_QUOTED_CHARS)}…` : text

/** A summary written in another language than the document's is sent back once (F-03). */
function proseLanguageIssues(
  { summarySentences, keyPoints }: MergedSummary,
  language: string,
): Issue[] {
  const written = proseInOtherLanguage([...summarySentences, ...keyPoints], language)
  return written
    ? [
        {
          kind: 'language',
          text: `summarySentences and keyPoints are written in "${written}"; write them in the language of the document body, "${language}"`,
        },
      ]
    : []
}

/** Schema first, then the checks a schema cannot express. */
function checkExtraction(
  value: unknown,
  documentMoney: ReadonlySet<string>,
  documentBare: ReadonlySet<number>,
): Checked<Extraction> {
  const parsed = extractionSchema.safeParse(value)
  if (!parsed.success) return { ok: false, issues: schemaIssues(parsed.error) }

  const extraction = parsed.data
  const issues: Issue[] = []
  if (!/^[a-z]{2}$/.test(extraction.language)) {
    issues.push({
      kind: 'language-code',
      text: 'language: must be a lowercase ISO 639-1 code such as "pl"',
    })
  }
  issues.push(...proseLanguageIssues(extraction, extraction.language))
  // documentDate is not checked: the app reads the date from documentDateSource, so a retry spent
  // on its format would be wasted.
  for (const sentence of ungroundedProse(extraction, documentMoney, documentBare)) {
    issues.push({
      kind: 'money',
      text: `this sentence states an amount the document does not contain: "${quotedBack(sentence)}"`,
    })
  }
  issues.push(...misspelledDates(extraction, extraction.language))
  for (const { date } of extraction.dates) {
    if (parseDate(date)?.iso !== date) {
      issues.push({
        kind: 'calendar-date',
        text: `dates: "${quotedBack(date)}" is not a real calendar date`,
      })
    }
  }
  return issues.length > 0
    ? { ok: false, issues: issues.slice(0, MAX_ISSUES) }
    : { ok: true, value: extraction }
}

/** Dates in the summary or key points whose month word is no month; only for known languages. */
function misspelledDates(
  { summarySentences, keyPoints }: MergedSummary,
  language: string,
): Issue[] {
  if (!DATE_WORD_LANGUAGES.has(language)) return []
  return [...summarySentences, ...keyPoints].flatMap(invalidDateWords).map((phrase) => ({
    kind: 'date-word',
    text: `this date has no valid month name: "${quotedBack(phrase)}"; write dates as the input does`,
  }))
}

/** The merged summary of a long document may name only money that its parts name. */
function checkMergedSummary(
  value: unknown,
  partsMoney: ReadonlySet<string>,
  language: string,
): Checked<MergedSummary> {
  const parsed = mergedSummarySchema.safeParse(value)
  if (!parsed.success) return { ok: false, issues: schemaIssues(parsed.error) }

  const issues: Issue[] = [
    ...ungroundedProse(parsed.data, partsMoney).map((sentence) => ({
      kind: 'money' as const,
      text: `this sentence states an amount the parts do not contain: "${quotedBack(sentence)}"`,
    })),
    ...proseLanguageIssues(parsed.data, language),
    ...misspelledDates(parsed.data, language),
  ]
  return issues.length > 0
    ? { ok: false, issues: issues.slice(0, MAX_ISSUES) }
    : { ok: true, value: parsed.data }
}

/**
 * Summary sentences and key points that name money the source text never states, next to a
 * currency or as a bare figure of a table ("55 350,00" named as «55 350,00 zł»).
 */
export function ungroundedProse(
  { summarySentences, keyPoints }: MergedSummary,
  sourceMoney: ReadonlySet<string>,
  sourceBare: ReadonlySet<number> = new Set(),
): string[] {
  return [...summarySentences, ...keyPoints].filter((sentence) =>
    [...moneyMentions(sentence)].some((money) => !moneyGrounded(money, sourceMoney, sourceBare)),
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

/** The models after `current` in the order they are asked, `current` first. */
function chainFrom(current: ModelProvider, providers: Providers): ModelProvider[] {
  const chain = [providers.primary, ...(providers.backups ?? []), providers.fallback].filter(
    (provider): provider is ModelProvider => provider !== undefined,
  )
  return chain.slice(Math.max(chain.indexOf(current), 0))
}

/** Each backup Gemini model gets this long, its retries included. */
const BACKUP_TIMEOUT_MS = 15_000

/**
 * Asks the current model; if it gives no answer at all (an HTTP error, a quota, a blocked region,
 * a timeout), the next model in the chain gets the same request. Bad content is not a reason to
 * switch: that is what the retry with the list of problems is for. Gemini models are retried with
 * backoff before the chain moves on; Workers AI, the last resort, is asked once.
 */
async function generate(
  current: ModelProvider,
  providers: Providers,
  prompt: Prompt,
  timeLeft: () => number,
): Promise<{
  text: string
  provider: ModelProvider
  failures: string[]
  fallbackReason?: FallbackReason
}> {
  const failures: string[] = []
  let lastError: unknown
  for (const provider of chainFrom(current, providers)) {
    try {
      const text =
        provider === providers.fallback
          ? await provider.generate(prompt, AbortSignal.timeout(timeLeft()))
          : await askWithRetries(
              provider,
              prompt,
              budget(
                timeLeft,
                provider === providers.primary ? PRIMARY_TIMEOUT_MS : BACKUP_TIMEOUT_MS,
              ),
              providers.retryDelayMs ?? RETRY_BASE_DELAY_MS,
            )
      // The reason is the fallback's: when the second Gemini model answers, Gemini did answer.
      const [firstFailure] = failures
      return firstFailure && provider === providers.fallback
        ? { text, provider, failures, fallbackReason: fallbackReason(firstFailure) }
        : { text, provider, failures }
    } catch (error) {
      failures.push(failureCode(error))
      lastError = error
    }
  }
  throw new AiUnavailableError(isTimeout(lastError), lastError, failures)
}

/** Time left for one model: at most `limit` from now, and never past the request's deadline. */
function budget(timeLeft: () => number, limit: number): () => number {
  const stopAt = Math.max(timeLeft() - limit, 0)
  return () => timeLeft() - stopAt
}

const isRetryable = (error: unknown) =>
  error instanceof ProviderError && error.status !== null && RETRYABLE_STATUSES.has(error.status)

/** Full jitter: a random pause up to the exponential cap, or the pause the provider asked for. */
export function retryDelay(retry: number, baseMs: number, askedMs: number | null): number {
  const jittered = Math.random() * baseMs * 2 ** retry
  return askedMs === null ? jittered : Math.max(askedMs, jittered)
}

/** One Gemini model, retried after the statuses Google advises to retry, within its own time. */
async function askWithRetries(
  provider: ModelProvider,
  prompt: Prompt,
  modelLeft: () => number,
  baseDelayMs: number,
): Promise<string> {
  for (let retry = 0; ; retry++) {
    try {
      return await provider.generate(prompt, AbortSignal.timeout(modelLeft()))
    } catch (error) {
      const asked = error instanceof ProviderError ? error.retryAfterMs : null
      const delay = retryDelay(retry, baseDelayMs, asked)
      const fits = modelLeft() >= delay + MIN_ATTEMPT_MS
      if (!isRetryable(error) || retry >= MAX_RETRIES || !fits) throw error
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}

/** Where the chain starts: the diagnostics panel can take the main model, or all Gemini, away. */
function firstProvider(simulate: Simulation | undefined, providers: Providers): ModelProvider {
  if (simulate === 'gemini-down') return providers.fallback ?? providers.primary
  if (simulate === 'primary-down') {
    return providers.backups?.[0] ?? providers.fallback ?? providers.primary
  }
  return providers.primary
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
  const failures: string[] = []
  const metaFor = (provider: ModelProvider, attempts: number, repairs: string[]) => ({
    provider: provider.name,
    model: provider.model,
    ...(reason ? { fallbackReason: reason } : {}),
    ...(failures.length > 0 ? { failures: [...failures] } : {}),
    attempts,
    repairs,
    durationMs: now() - started,
    promptVersion: PROMPT_VERSION,
    ...(retryReasons.length > 0 ? { retryReasons: [...retryReasons] } : {}),
  })

  let provider = firstProvider(task.simulate, providers)
  const repairs: string[] = []
  let previousAnswer = ''
  let issues: Issue[] = []
  // Why the first answer was sent back, by kind: the log and the result's meta say it.
  let retryReasons: IssueKind[] = []
  // A schema-valid first answer that failed a check: kept, in case the retry gives nothing better.
  let firstAnswer: { value: T; provider: ModelProvider } | null = null
  const withFirstAnswer = (attempts: number) =>
    firstAnswer
      ? { value: firstAnswer.value, meta: metaFor(firstAnswer.provider, attempts, repairs) }
      : null

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt === 2 && timeLeft() < MIN_ATTEMPT_MS) {
      const kept = withFirstAnswer(1)
      if (kept) return kept
      break
    }

    const prompt =
      attempt === 1
        ? task.prompt
        : {
            ...task.prompt,
            parts: [
              ...task.prompt.parts,
              retryPart(
                previousAnswer,
                issues.map((issue) => issue.text),
                task.nonce,
              ),
            ],
          }
    let answer: Awaited<ReturnType<typeof generate>>
    try {
      answer = await generate(provider, providers, prompt, timeLeft)
    } catch (error) {
      const kept = attempt === 2 ? withFirstAnswer(1) : null
      if (kept) return kept
      throw error
    }
    provider = answer.provider
    failures.push(...answer.failures)
    reason = answer.fallbackReason ?? reason

    const text = applySimulation(answer.text, task.simulate, attempt)
    const parsed = parseModelJson(text)
    repairs.push(...parsed.repairs)
    const checked = parsed.ok
      ? task.check(parsed.value)
      : {
          ok: false as const,
          issues: [{ kind: 'json' as const, text: 'the answer is not a valid JSON object' }],
        }

    if (checked.ok) return { value: checked.value, meta: metaFor(provider, attempt, repairs) }

    if (attempt === 2 && parsed.ok) {
      const accepted = task.lastChance(parsed.value)
      if (accepted !== null) return { value: accepted, meta: metaFor(provider, attempt, repairs) }
    }
    if (attempt === 1 && parsed.ok) {
      const acceptable = task.lastChance(parsed.value)
      if (acceptable !== null) firstAnswer = { value: acceptable, provider }
    }

    previousAnswer = text
    issues = checked.issues
    if (attempt === 1) retryReasons = [...new Set(issues.map((issue) => issue.kind))]
  }

  const kept = withFirstAnswer(2)
  if (kept) return kept
  throw new AiInvalidError(issues.map((issue) => issue.text))
}

const newNonce = () => crypto.randomUUID().slice(0, 8)

/** The analysis of a document, or of one part of a long one. */
export async function analyzeDocument(
  request: AnalyzeRequest,
  providers: Providers,
  now: () => number = Date.now,
): Promise<AnalyzeResponse> {
  const nonce = newNonce()
  const trustedText = withoutInjectionLines(request.pages.map((page) => page.text).join('\n'))
  const documentMoney = moneyMentions(trustedText)
  const documentBare = bareFigures(trustedText)
  const { value, meta } = await askModel(
    {
      prompt: buildPrompt(request, nonce),
      nonce,
      simulate: request.simulate,
      check: (answer) => checkExtraction(answer, documentMoney, documentBare),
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
        return text
          ? { ok: true, value: text }
          : { ok: false, issues: [{ kind: 'schema', text: 'text: expected a string' }] }
      },
      lastChance: read,
    },
    {
      primary: providers.primary,
      ...(providers.backups ? { backups: providers.backups } : {}),
      ...(providers.retryDelayMs === undefined ? {} : { retryDelayMs: providers.retryDelayMs }),
    },
    now,
  )
  return { text: value.text, meta }
}
