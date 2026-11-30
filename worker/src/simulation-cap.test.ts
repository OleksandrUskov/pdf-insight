import { describe, expect, it } from 'vitest'
import { GEMINI_DOWN_PER_DAY } from '../../shared/api'
import { COUNT_TTL_SECONDS, takeGeminiDownRun } from './simulation-cap'
import { fakeCounters } from './test/fake-counters'

const evening = new Date('2026-11-30T23:59:59Z')
const nextMorning = new Date('2026-12-01T00:00:00Z')

describe('takeGeminiDownRun', () => {
  it(`lets the simulation run ${String(GEMINI_DOWN_PER_DAY)} times a day, then refuses it`, async () => {
    const counters = fakeCounters()
    const answers = []

    for (let run = 0; run <= GEMINI_DOWN_PER_DAY; run++) {
      answers.push(await takeGeminiDownRun(counters.kv, evening))
    }

    expect(answers).toEqual([...Array<string>(GEMINI_DOWN_PER_DAY).fill('taken'), 'used-up'])
    expect(counters.put).toHaveBeenCalledTimes(GEMINI_DOWN_PER_DAY)
  })

  it('counts each UTC day on its own', async () => {
    const counters = fakeCounters({
      'simulation:gemini-down:2026-11-30': String(GEMINI_DOWN_PER_DAY),
    })

    expect(await takeGeminiDownRun(counters.kv, evening)).toBe('used-up')
    expect(await takeGeminiDownRun(counters.kv, nextMorning)).toBe('taken')
    expect(counters.store.get('simulation:gemini-down:2026-12-01')).toBe('1')
  })

  it('keeps a day’s count past the end of that day', async () => {
    const counters = fakeCounters()

    await takeGeminiDownRun(counters.kv, evening)

    expect(counters.put.mock.calls[0]?.[2]).toEqual({ expirationTtl: COUNT_TTL_SECONDS })
    expect(COUNT_TTL_SECONDS).toBeGreaterThan(24 * 60 * 60)
  })

  it('does not run the simulation when the count cannot be read or written', async () => {
    const unreadable = fakeCounters()
    unreadable.get.mockRejectedValueOnce(new Error('KV GET failed: 500'))
    const unwritable = fakeCounters()
    unwritable.put.mockRejectedValueOnce(new Error('KV PUT failed: 429 Too Many Requests'))
    const garbled = fakeCounters({ 'simulation:gemini-down:2026-11-30': 'many' })

    expect(await takeGeminiDownRun(unreadable.kv, evening)).toBe('unavailable')
    expect(await takeGeminiDownRun(unwritable.kv, evening)).toBe('unavailable')
    expect(await takeGeminiDownRun(garbled.kv, evening)).toBe('unavailable')
  })
})
