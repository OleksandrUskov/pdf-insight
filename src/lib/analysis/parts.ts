import {
  MAX_PARTS,
  MAX_REQUEST_CHARS,
  PART_CHARS,
  type AnalysisMeta,
  type AnalyzeResponse,
  type MergeResponse,
  type RequestPage,
} from '../../../shared/api'
import type { Extraction } from '../../../shared/extraction-schema'

/** Long documents (F-08): split at page boundaries, analysed part by part, then combined. */

const charsOf = (pages: readonly RequestPage[]) =>
  pages.reduce((sum, page) => sum + page.text.length, 0)

/**
 * Splits the pages into parts of similar size, never inside a page, keeping their order. A
 * document that fits in one part is returned whole. Null when the document cannot be split within
 * the limits: too many parts, or a part longer than one request may carry.
 */
export function splitIntoParts(
  pages: readonly RequestPage[],
  partChars: number = PART_CHARS,
): RequestPage[][] | null {
  const total = charsOf(pages)
  if (total <= partChars) return [[...pages]]

  const count = Math.ceil(total / partChars)
  if (count > MAX_PARTS) return null

  // Each page goes to the part its middle falls into. The parts come out in order and of about
  // equal size, and there are never more of them than needed: cutting greedily at a target size
  // would leave a crumb of a last part when the pages do not add up evenly.
  const target = total / count
  const parts: RequestPage[][] = Array.from({ length: count }, () => [])
  let before = 0
  for (const page of pages) {
    const index = Math.min(count - 1, Math.floor((before + page.text.length / 2) / target))
    parts[index]?.push(page)
    before += page.text.length
  }

  const filled = parts.filter((part) => part.length > 0)
  return filled.every((part) => charsOf(part) <= MAX_REQUEST_CHARS) ? filled : null
}

/** The language most parts are written in; on a tie, the language of the earliest of them. */
export function mainLanguage(parts: readonly AnalyzeResponse[]): string {
  const counts = new Map<string, number>()
  for (const { extraction } of parts) {
    counts.set(extraction.language, (counts.get(extraction.language) ?? 0) + 1)
  }
  let best = parts[0]?.extraction.language ?? 'pl'
  for (const [language, count] of counts) {
    if (count > (counts.get(best) ?? 0)) best = language
  }
  return best
}

/** One list from several, taking one item from each in turn, so no part crowds out the others. */
function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length))
  const result: T[] = []
  for (let index = 0; index < longest; index++) {
    for (const list of lists) {
      const item = list[index]
      if (item !== undefined) result.push(item)
    }
  }
  return result
}

/**
 * The answers for the parts and the merged summary, as one answer for the whole document. What
 * describes the document as a whole (type, title, date) comes from the earliest part that states
 * it; lists are joined, and the result builder removes duplicates and checks every item against
 * the full text, exactly as for a document sent whole.
 */
export function combineParts(
  parts: readonly AnalyzeResponse[],
  merge: MergeResponse,
): AnalyzeResponse {
  const extractions = parts.map((part) => part.extraction)
  const dated = extractions.find((extraction) => extraction.documentDate !== null)

  const extraction: Extraction = {
    language: mainLanguage(parts),
    type: extractions[0]?.type ?? 'inne',
    title: extractions.find((item) => item.title !== null)?.title ?? null,
    documentDate: dated?.documentDate ?? null,
    documentDateSource: dated?.documentDateSource ?? null,
    summarySentences: merge.merged.summarySentences,
    keyPoints: merge.merged.keyPoints,
    organizations: extractions.flatMap((item) => item.organizations),
    people: extractions.flatMap((item) => item.people),
    amounts: extractions.flatMap((item) => item.amounts),
    dates: extractions.flatMap((item) => item.dates),
    keywords: interleave(extractions.map((item) => item.keywords)),
    injectionAttempts: extractions.flatMap((item) => item.injectionAttempts),
  }

  const metas = [...parts.map((part) => part.meta), merge.meta]
  const reason = metas.find((item) => item.fallbackReason)?.fallbackReason
  const meta: AnalysisMeta = {
    // The weaker model is named whenever it answered for any part.
    provider: metas.some((item) => item.provider === 'workers-ai') ? 'workers-ai' : 'gemini',
    model: [...new Set(metas.map((item) => item.model))].join(', '),
    ...(reason ? { fallbackReason: reason } : {}),
    attempts: Math.max(...metas.map((item) => item.attempts)),
    repairs: [...new Set(metas.flatMap((item) => item.repairs))],
    // The parts run at the same time, so the slowest of them and the merge make the wait.
    durationMs: Math.max(...parts.map((part) => part.meta.durationMs)) + merge.meta.durationMs,
    promptVersion: merge.meta.promptVersion,
  }

  return { extraction, meta }
}
