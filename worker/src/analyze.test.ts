import { describe, expect, it, vi } from 'vitest'
import type { AnalyzeRequest, MergeRequest, Simulation } from '../../shared/api'
import type { Extraction } from '../../shared/extraction-schema'
import { AiInvalidError, AiUnavailableError, analyzeDocument, mergeSummaries } from './analyze'
import type { Prompt } from './prompt'
import { ProviderError, type ModelProvider } from './providers'

const documentText =
  'Umowa serwisowa nr 7/2026 zawarta 1 września 2026 r. Wynagrodzenie: 12 500,00 zł netto miesięcznie.'

function request(simulate?: Simulation): AnalyzeRequest {
  return { pageCount: 1, pages: [{ page: 1, text: documentText, source: 'text' }], simulate }
}

const valid: Extraction = {
  language: 'pl',
  type: 'umowa',
  title: 'Umowa serwisowa nr 7/2026',
  documentDate: '2026-09-01',
  documentDateSource: '1 września 2026 r.',
  summarySentences: [
    'Umowa serwisowa nr 7/2026 została zawarta 1 września 2026 r.',
    'Wynagrodzenie wynosi 12 500,00 zł netto miesięcznie.',
    'Umowa nie wskazuje stron z nazwy.',
  ],
  keyPoints: ['Umowa serwisowa', 'Wynagrodzenie 12 500,00 zł netto', 'Zawarta 1 września 2026 r.'],
  organizations: [],
  people: [],
  amounts: [
    { source: '12 500,00 zł', page: 1, value: 12500, currency: 'PLN', context: 'wynagrodzenie' },
  ],
  dates: [{ source: '1 września 2026 r.', page: 1, date: '2026-09-01', context: 'zawarcie umowy' }],
  keywords: ['serwis', 'wynagrodzenie', 'umowa'],
  injectionAttempts: [],
}

/** A model that answers with the given texts in turn and remembers what it was asked. */
function fakeModel(name: ModelProvider['name'], answers: (string | Error)[]) {
  const prompts: Prompt[] = []
  const generate = vi.fn((prompt: Prompt) => {
    prompts.push(prompt)
    const next = answers.shift() ?? new Error('no more answers')
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
  })
  const provider: ModelProvider = { name, model: `${name}-test`, generate }
  return { provider, prompts, generate }
}

const json = (value: unknown) => JSON.stringify(value)

describe('analyzeDocument', () => {
  it('accepts a valid first answer from Gemini', async () => {
    const gemini = fakeModel('gemini', [json(valid)])
    const workersAi = fakeModel('workers-ai', [])

    const result = await analyzeDocument(request(), {
      primary: gemini.provider,
      fallback: workersAi.provider,
    })

    expect(result.extraction).toEqual(valid)
    expect(result.meta).toMatchObject({ provider: 'gemini', attempts: 1, repairs: [] })
    expect(workersAi.generate).not.toHaveBeenCalled()
  })

  it('repairs a fenced answer in code instead of spending the retry', async () => {
    const gemini = fakeModel('gemini', [json(valid)])

    const result = await analyzeDocument(request('repairable-json'), {
      primary: gemini.provider,
      fallback: fakeModel('workers-ai', []).provider,
    })

    expect(result.meta.attempts).toBe(1)
    // The fence is cut out with its content, so the sentence after it goes in the same step.
    expect(result.meta.repairs).toEqual(['removed a Markdown code fence'])
  })

  it('retries once with the list of problems, and accepts the second answer', async () => {
    const gemini = fakeModel('gemini', [json(valid), json(valid)])

    const result = await analyzeDocument(request('invalid-then-valid'), {
      primary: gemini.provider,
      fallback: fakeModel('workers-ai', []).provider,
    })

    expect(result.meta.attempts).toBe(2)
    expect(gemini.prompts[1]?.parts.at(-1)).toContain('- summarySentences:')
  })

  it('gives up after two invalid answers', async () => {
    const gemini = fakeModel('gemini', [json(valid), json(valid)])

    await expect(
      analyzeDocument(request('invalid-twice'), {
        primary: gemini.provider,
        fallback: fakeModel('workers-ai', []).provider,
      }),
    ).rejects.toBeInstanceOf(AiInvalidError)
    expect(gemini.generate).toHaveBeenCalledTimes(2)
  })

  it('asks the fallback model when Gemini does not answer', async () => {
    const gemini = fakeModel('gemini', [new ProviderError('quota', 429)])
    const workersAi = fakeModel('workers-ai', [json(valid)])

    const result = await analyzeDocument(request(), {
      primary: gemini.provider,
      fallback: workersAi.provider,
    })

    expect(result.meta).toMatchObject({ provider: 'workers-ai', model: 'workers-ai-test' })
  })

  it('skips Gemini entirely when the primary-down fault is injected', async () => {
    const gemini = fakeModel('gemini', [json(valid)])
    const workersAi = fakeModel('workers-ai', [json(valid)])

    await analyzeDocument(request('primary-down'), {
      primary: gemini.provider,
      fallback: workersAi.provider,
    })

    expect(gemini.generate).not.toHaveBeenCalled()
  })

  it('reports that no model is available when both fail', async () => {
    const gemini = fakeModel('gemini', [new ProviderError('down', 503)])
    const workersAi = fakeModel('workers-ai', [new ProviderError('down', null)])

    await expect(
      analyzeDocument(request(), { primary: gemini.provider, fallback: workersAi.provider }),
    ).rejects.toBeInstanceOf(AiUnavailableError)
  })

  it('sends a summary with an amount the document does not state back for a retry', async () => {
    const invented = {
      ...valid,
      summarySentences: [...valid.summarySentences.slice(0, 2), 'Wartość umowy wynosi 1 zł.'],
    }
    const gemini = fakeModel('gemini', [json(invented), json(valid)])

    const result = await analyzeDocument(request(), {
      primary: gemini.provider,
      fallback: fakeModel('workers-ai', []).provider,
    })

    expect(result.meta.attempts).toBe(2)
    expect(gemini.prompts[1]?.parts.at(-1)).toContain('Wartość umowy wynosi 1 zł.')
    expect(result.extraction.summarySentences).toEqual(valid.summarySentences)
  })
})

describe('mergeSummaries', () => {
  const mergeRequest = (simulate?: Simulation): MergeRequest => ({
    language: 'pl',
    parts: [
      {
        summarySentences: ['Umowa serwisowa zawarta 1 września 2026 r.', 'Opłata: 12 500,00 zł.'],
        keyPoints: ['Opłata 12 500,00 zł netto'],
      },
      {
        summarySentences: ['Aneks podnosi opłatę do 13 100,00 zł od kwietnia 2027 r.'],
        keyPoints: ['Nowa opłata 13 100,00 zł'],
      },
    ],
    simulate,
  })
  const merged = {
    summarySentences: [
      'Umowa serwisowa została zawarta 1 września 2026 r.',
      'Opłata wynosiła 12 500,00 zł netto.',
      'Aneks podnosi ją do 13 100,00 zł od kwietnia 2027 r.',
    ],
    keyPoints: ['Umowa serwisowa', 'Opłata 13 100,00 zł od kwietnia 2027 r.', 'Zawarta 1 września'],
  }

  it('returns one summary of the whole document', async () => {
    const gemini = fakeModel('gemini', [json(merged)])

    const result = await mergeSummaries(mergeRequest(), {
      primary: gemini.provider,
      fallback: fakeModel('workers-ai', []).provider,
    })

    expect(result.merged).toEqual(merged)
    expect(result.meta).toMatchObject({ provider: 'gemini', attempts: 1 })
  })

  it('asks for the merged summary in the schema of a summary, not of an extraction', async () => {
    const gemini = fakeModel('gemini', [json(merged)])

    await mergeSummaries(mergeRequest(), {
      primary: gemini.provider,
      fallback: fakeModel('workers-ai', []).provider,
    })

    expect(Object.keys(gemini.prompts[0]?.responseSchema.properties ?? {})).toEqual([
      'summarySentences',
      'keyPoints',
    ])
  })

  it('sends back a merged summary that names an amount no part states', async () => {
    const invented = {
      ...merged,
      summarySentences: [...merged.summarySentences.slice(0, 2), 'Łączna wartość to 99 000 zł.'],
    }
    const gemini = fakeModel('gemini', [json(invented), json(merged)])

    const result = await mergeSummaries(mergeRequest(), {
      primary: gemini.provider,
      fallback: fakeModel('workers-ai', []).provider,
    })

    expect(result.meta.attempts).toBe(2)
    expect(gemini.prompts[1]?.parts.at(-1)).toContain('the parts do not contain')
    expect(result.merged).toEqual(merged)
  })

  it('applies the diagnostics faults to the merge as well', async () => {
    const gemini = fakeModel('gemini', [json(merged), json(merged)])

    await expect(
      mergeSummaries(mergeRequest('invalid-twice'), {
        primary: gemini.provider,
        fallback: fakeModel('workers-ai', []).provider,
      }),
    ).rejects.toBeInstanceOf(AiInvalidError)
  })
})
