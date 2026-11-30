import { describe, expect, it, vi } from 'vitest'
import type { Prompt } from './prompt'
import { MAX_OUTPUT_TOKENS, ProviderError, workersAiProvider } from './providers'

const prompt: Prompt = {
  system: 'System.',
  parts: ['Dokument.'],
  responseSchema: { type: 'object' },
}
const llama = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

describe('workersAiProvider', () => {
  it('asks a Llama model in its own format, with room for the whole answer', async () => {
    const run = vi.fn(() => Promise.resolve({ response: { type: 'umowa' } }))
    const provider = workersAiProvider({ run } as unknown as Ai, llama)

    const text = await provider.generate(prompt, AbortSignal.timeout(1000))

    expect(run).toHaveBeenCalledWith(
      llama,
      expect.objectContaining({
        max_tokens: MAX_OUTPUT_TOKENS,
        response_format: { type: 'json_schema', json_schema: prompt.responseSchema },
      }),
    )
    expect(text).toContain('umowa')
  })

  it('refuses an image instead of sending it to a model that cannot read one', async () => {
    const run = vi.fn()
    const provider = workersAiProvider({ run } as unknown as Ai, llama)

    await expect(
      provider.generate(
        { ...prompt, images: [{ mimeType: 'image/jpeg', data: 'aGVsbG8=' }] },
        AbortSignal.timeout(1000),
      ),
    ).rejects.toBeInstanceOf(ProviderError)
    expect(run).not.toHaveBeenCalled()
  })
})
