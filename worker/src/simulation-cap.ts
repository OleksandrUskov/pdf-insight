import { GEMINI_DOWN_PER_DAY } from '../../shared/api'

/** A day's count outlives its day, so it cannot expire while that day's requests still come. */
export const COUNT_TTL_SECONDS = 2 * 24 * 60 * 60

/** 'unavailable': the counter could not be read or written, so nobody knows today's count. */
export type CapAnswer = 'taken' | 'used-up' | 'unavailable'

/**
 * Takes one of today's runs of the `gemini-down` simulation, for all visitors together.
 *
 * Each run sends a request straight to Workers AI, whose free allocation is 10,000 neurons a day;
 * one analysis of the test contract spends about 250 of them on its input alone (measured). The
 * rate limits count per minute and cannot protect a daily allocation: without this cap, one button
 * could spend it and leave a real Gemini outage without its fallback.
 *
 * Days are UTC days. Workers KV is eventually consistent, so requests arriving together in
 * different places may read the same count: the cap bounds the spending without being exact. A
 * count that cannot be read is not under the cap, so then the simulation does not run.
 */
export async function takeGeminiDownRun(
  counters: KVNamespace,
  now: Date = new Date(),
): Promise<CapAnswer> {
  const key = `simulation:gemini-down:${now.toISOString().slice(0, 10)}`
  try {
    const used = Number((await counters.get(key)) ?? '0')
    if (!Number.isInteger(used) || used < 0) return 'unavailable'
    if (used >= GEMINI_DOWN_PER_DAY) return 'used-up'
    await counters.put(key, String(used + 1), { expirationTtl: COUNT_TTL_SECONDS })
    return 'taken'
  } catch {
    return 'unavailable'
  }
}
