import { z } from 'zod'
import type { AnalyzeRequest, AnalyzeResponse, Simulation } from '../../shared/api'
import { extractionSchema, type Extraction } from '../../shared/extraction-schema'
import { withoutInjectionLines } from '../../shared/injection'
import { moneyMentions } from '../../shared/money'
import { parseModelJson } from './model-json'
import { buildPrompt, PROMPT_VERSION, retryPart, type Prompt } from './prompt'
import { ProviderError, type ModelProvider } from './providers'

/**
 * Gemini answers the test contract well inside the brief's 30 seconds. When it is down, the
 * fallback model can need 20 to 35 seconds; a late result beats an error, so the whole request
 * may take up to 50 seconds before it gives up.
 */
const DEADLINE_MS = 50_000
/** Gemini gets this long before the fallback model takes over. */
const PRIMARY_TIMEOUT_MS = 20_000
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

  constructor(timedOut: boolean, cause: unknown) {
    super('No model answered', { cause })
    this.name = 'AiUnavailableError'
    this.timedOut = timedOut
  }
}

export interface Providers {
  primary: ModelProvider
  fallback: ModelProvider
}

type Checked = { ok: true; extraction: Extraction } | { ok: false; issues: string[] }

/** Schema first, then the checks a schema cannot express. */
function checkExtraction(value: unknown, documentMoney: ReadonlySet<string>): Checked {
  const parsed = extractionSchema.safeParse(value)
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues
        .slice(0, MAX_ISSUES)
        .map((issue) => `${issue.path.join('.') || 'answer'}: ${issue.message}`),
    }
  }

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
  return issues.length > 0 ? { ok: false, issues } : { ok: true, extraction }
}

/** Summary sentences and key points that name money the document never states. */
export function ungroundedProse(
  extraction: Extraction,
  documentMoney: ReadonlySet<string>,
): string[] {
  return [...extraction.summarySentences, ...extraction.keyPoints].filter((sentence) =>
    [...moneyMentions(sentence)].some((money) => !documentMoney.has(money)),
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
 * Asks the current provider; if it does not answer at all (an HTTP error, a quota, a blocked
 * region, a timeout), the fallback gets the same request. Bad content is not a reason to switch:
 * that is what the retry is for.
 */
async function generate(
  current: ModelProvider,
  providers: Providers,
  prompt: Prompt,
  timeLeft: () => number,
): Promise<{ text: string; provider: ModelProvider }> {
  try {
    const timeout =
      current === providers.primary ? Math.min(timeLeft(), PRIMARY_TIMEOUT_MS) : timeLeft()
    return { text: await current.generate(prompt, AbortSignal.timeout(timeout)), provider: current }
  } catch (error) {
    if (current === providers.fallback) throw new AiUnavailableError(isTimeout(error), error)
    try {
      const text = await providers.fallback.generate(prompt, AbortSignal.timeout(timeLeft()))
      return { text, provider: providers.fallback }
    } catch (fallbackError) {
      throw new AiUnavailableError(isTimeout(fallbackError), fallbackError)
    }
  }
}

/**
 * One analysis: up to two answers from the model. An answer is parsed (with cheap repairs),
 * validated against the schema and checked for invented figures. A failed first answer is sent
 * back once with the list of problems; if the second one still fails the schema, the request fails.
 */
export async function analyzeDocument(
  request: AnalyzeRequest,
  providers: Providers,
  now: () => number = Date.now,
): Promise<AnalyzeResponse> {
  const started = now()
  const timeLeft = () => DEADLINE_MS - (now() - started)
  const nonce = crypto.randomUUID().slice(0, 8)
  const prompt = buildPrompt(request, nonce)
  const documentMoney = moneyMentions(
    withoutInjectionLines(request.pages.map((page) => page.text).join('\n')),
  )

  let provider = request.simulate === 'primary-down' ? providers.fallback : providers.primary
  const repairs: string[] = []
  let previousAnswer = ''
  let issues: string[] = []

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt === 2 && timeLeft() < MIN_ATTEMPT_MS) break

    const attemptPrompt =
      attempt === 1
        ? prompt
        : { ...prompt, parts: [...prompt.parts, retryPart(previousAnswer, issues, nonce)] }
    const answer = await generate(provider, providers, attemptPrompt, timeLeft)
    provider = answer.provider

    const text = applySimulation(answer.text, request.simulate, attempt)
    const parsed = parseModelJson(text)
    repairs.push(...parsed.repairs)
    const checked = parsed.ok
      ? checkExtraction(parsed.value, documentMoney)
      : { ok: false as const, issues: ['the answer is not a valid JSON object'] }

    if (checked.ok) {
      return {
        extraction: checked.extraction,
        meta: {
          provider: provider.name,
          model: provider.model,
          attempts: attempt,
          repairs,
          durationMs: now() - started,
          promptVersion: PROMPT_VERSION,
        },
      }
    }

    // On the last attempt a schema-valid answer is accepted: the app checks every amount and date
    // against the document anyway and warns about prose figures it cannot find there.
    if (attempt === 2 && parsed.ok) {
      const lastChance = extractionSchema.safeParse(parsed.value)
      if (lastChance.success && /^[a-z]{2}$/.test(lastChance.data.language)) {
        return {
          extraction: lastChance.data,
          meta: {
            provider: provider.name,
            model: provider.model,
            attempts: attempt,
            repairs,
            durationMs: now() - started,
            promptVersion: PROMPT_VERSION,
          },
        }
      }
    }

    previousAnswer = text
    issues = checked.issues
  }

  throw new AiInvalidError(issues)
}
