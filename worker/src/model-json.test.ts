import { describe, expect, it } from 'vitest'
import { parseModelJson } from './model-json'

describe('parseModelJson', () => {
  it('takes a clean JSON object as it is', () => {
    expect(parseModelJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 }, repairs: [] })
  })

  it('removes a Markdown code fence', () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({
      ok: true,
      value: { a: 1 },
      repairs: ['removed a Markdown code fence'],
    })
  })

  it('drops a sentence the model wrote around the object', () => {
    const result = parseModelJson('Oto wynik: {"a":1} Gotowe.')

    expect(result).toEqual({
      ok: true,
      value: { a: 1 },
      repairs: ['dropped text around the JSON object'],
    })
  })

  it('removes trailing commas', () => {
    expect(parseModelJson('{"a":[1,2,],}')).toEqual({
      ok: true,
      value: { a: [1, 2] },
      repairs: ['removed trailing commas'],
    })
  })

  it('gives up on text that is not JSON, so the retry can ask again', () => {
    expect(parseModelJson('Nie mogę tego zrobić.').ok).toBe(false)
  })
})
