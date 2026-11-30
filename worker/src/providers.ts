import { z } from 'zod'
import type { Prompt } from './prompt'

/** A language model the Worker can ask for a JSON answer in a given schema. */
export interface ModelProvider {
  name: 'gemini' | 'workers-ai'
  model: string
  /** Returns the model's raw text answer, or throws a ProviderError. */
  generate(prompt: Prompt, signal: AbortSignal): Promise<string>
}

/** The provider did not give an answer at all: an HTTP error, a timeout, a block. */
export class ProviderError extends Error {
  readonly status: number | null
  /** How long the provider asked us to wait before trying again, if it said so. */
  readonly retryAfterMs: number | null

  constructor(
    message: string,
    status: number | null = null,
    options?: ErrorOptions & { retryAfterMs?: number | null },
  ) {
    super(message, options)
    this.name = 'ProviderError'
    this.status = status
    this.retryAfterMs = options?.retryAfterMs ?? null
  }
}

/** Google's error body may carry RetryInfo ("retryDelay": "17s"); only that field is read. */
const googleRetrySchema = z.object({
  error: z.object({
    details: z.array(z.object({ retryDelay: z.string().optional() }).loose()).optional(),
  }),
})

/**
 * How long Google asks us to wait: the Retry-After header (seconds) or RetryInfo in the body.
 * Null when it does not say. Nothing else of the body is kept: it could echo the document.
 */
async function retryAfterMs(response: Response): Promise<number | null> {
  const header = Number(response.headers.get('Retry-After'))
  if (Number.isFinite(header) && header > 0) return header * 1000
  const body = googleRetrySchema.safeParse(await response.json().catch(() => null))
  const delay = body.data?.error.details?.find((detail) => detail.retryDelay)?.retryDelay
  const seconds = delay ? /^(\d+(?:\.\d+)?)s$/.exec(delay)?.[1] : undefined
  return seconds ? Number(seconds) * 1000 : null
}

/** The longest answer either model may give, in tokens. */
export const MAX_OUTPUT_TOKENS = 8192

/**
 * The window of the default fallback model, @cf/meta/llama-3.3-70b-instruct-fp8-fast, its answer
 * included (Cloudflare's model page). Every request is sized to fit it (MAX_REQUEST_CHARS); a
 * different FALLBACK_MODEL means measuring again.
 */
export const FALLBACK_WINDOW_TOKENS = 24_000

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z
          .object({
            parts: z.array(
              z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
            ),
          })
          .optional(),
      }),
    )
    .optional(),
})

/**
 * Google Gemini over REST. The key goes in a header, never in the URL, where logs could keep it.
 * No temperature or top-p: current Gemini models ignore them.
 */
export function geminiProvider(apiKey: string, model: string): ModelProvider {
  return {
    name: 'gemini',
    model,
    async generate(prompt, signal) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: prompt.system }] },
            contents: [
              {
                role: 'user',
                parts: [
                  ...prompt.parts.map((text) => ({ text })),
                  ...(prompt.images ?? []).map(({ mimeType, data }) => ({
                    inlineData: { mimeType, data },
                  })),
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              responseJsonSchema: prompt.responseSchema,
              thinkingConfig: { thinkingLevel: 'low' },
              maxOutputTokens: MAX_OUTPUT_TOKENS,
            },
          }),
        },
      )
      // The body of an error can echo the document, so it is neither returned nor logged.
      if (!response.ok) {
        throw new ProviderError('Gemini answered with an error', response.status, {
          retryAfterMs: await retryAfterMs(response),
        })
      }

      const data = geminiResponseSchema.parse(await response.json())
      const candidate = data.candidates?.[0]
      const text = (candidate?.content?.parts ?? [])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('')
      // A cut-off or blocked answer is still an answer: it fails validation and gets the retry.
      return candidate?.finishReason === 'STOP' ? text : ''
    },
  }
}

const workersAiOutputSchema = z.union([
  // OpenAI-style models such as Gemma 4.
  z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) }),
  // Older Workers AI models; in JSON mode `response` may already be an object.
  z.object({ response: z.union([z.string(), z.record(z.string(), z.unknown())]) }),
])

/**
 * Workers AI takes two request formats: OpenAI-style models (Gemma, GLM, gpt-oss) want a named
 * schema and max_completion_tokens; the older text models (Llama under @cf/meta/) want the bare
 * schema and max_tokens, whose default of 256 would cut the JSON off.
 */
function workersAiInput(model: string, prompt: Prompt): Record<string, unknown> {
  const messages = [
    { role: 'system', content: prompt.system },
    { role: 'user', content: prompt.parts.join('\n\n') },
  ]
  if (model.startsWith('@cf/meta/')) {
    return {
      messages,
      response_format: { type: 'json_schema', json_schema: prompt.responseSchema },
      max_tokens: MAX_OUTPUT_TOKENS,
    }
  }
  return {
    messages,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'pdf_insight', schema: prompt.responseSchema, strict: true },
    },
    chat_template_kwargs: { enable_thinking: false },
    max_completion_tokens: MAX_OUTPUT_TOKENS,
  }
}

/** Cloudflare Workers AI through the AI binding: no key at all, used when Gemini does not answer. */
export function workersAiProvider(ai: Ai, model: string): ModelProvider {
  return {
    name: 'workers-ai',
    model,
    async generate(prompt, signal) {
      if (prompt.images?.length) throw new ProviderError('The fallback model does not read images')
      // The binding's types list only the models known when they were generated; the model name
      // comes from configuration, so the call is typed loosely and the answer is checked below.
      const run = ai.run(
        model as keyof AiModels,
        workersAiInput(model, prompt) as never,
      ) as Promise<unknown>

      const aborted = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => {
          reject(new ProviderError('Workers AI timed out', null, { cause: signal.reason }))
        })
      })
      let output: unknown
      try {
        output = await Promise.race([run, aborted])
      } catch (error) {
        if (error instanceof ProviderError) throw error
        throw new ProviderError('Workers AI failed', null, { cause: error })
      }

      const parsed = workersAiOutputSchema.safeParse(output)
      if (!parsed.success) return ''
      if ('choices' in parsed.data) return parsed.data.choices[0]?.message.content ?? ''
      const { response } = parsed.data
      return typeof response === 'string' ? response : JSON.stringify(response)
    },
  }
}
