import { z } from 'zod'
import { extractionSchema } from '../../shared/extraction-schema'
import type { Prompt } from './prompt'

/** A language model the Worker can ask for an extraction. */
export interface ModelProvider {
  name: 'gemini' | 'workers-ai'
  model: string
  /** Returns the model's raw text answer, or throws a ProviderError. */
  generate(prompt: Prompt, signal: AbortSignal): Promise<string>
}

/** The provider did not give an answer at all: an HTTP error, a timeout, a block. */
export class ProviderError extends Error {
  readonly status: number | null

  constructor(message: string, status: number | null = null, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ProviderError'
    this.status = status
  }
}

/**
 * The response JSON Schema, generated once from the shared Zod schema so the model and the
 * validator can never disagree. `$schema` is dropped: it is metadata, not a constraint.
 */
const generatedSchema: Record<string, unknown> = { ...z.toJSONSchema(extractionSchema) }
delete generatedSchema.$schema
export const EXTRACTION_JSON_SCHEMA = generatedSchema

const MAX_OUTPUT_TOKENS = 8192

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
            contents: [{ role: 'user', parts: prompt.parts.map((text) => ({ text })) }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseJsonSchema: EXTRACTION_JSON_SCHEMA,
              thinkingConfig: { thinkingLevel: 'low' },
              maxOutputTokens: MAX_OUTPUT_TOKENS,
            },
          }),
        },
      )
      // The body of an error can echo the document, so it is neither returned nor logged.
      if (!response.ok) throw new ProviderError('Gemini answered with an error', response.status)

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

/** Cloudflare Workers AI through the AI binding: no key at all, used when Gemini does not answer. */
export function workersAiProvider(ai: Ai, model: string): ModelProvider {
  return {
    name: 'workers-ai',
    model,
    async generate(prompt, signal) {
      const run = ai.run(
        model as keyof AiModels,
        {
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.parts.join('\n\n') },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'pdf_insight', schema: EXTRACTION_JSON_SCHEMA, strict: true },
          },
          chat_template_kwargs: { enable_thinking: false },
          max_completion_tokens: MAX_OUTPUT_TOKENS,
        } as never,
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
