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
 * document that fits in one part is returned whole. It takes as many parts as PART_CHARS asks
 * for, or more, up to MAX_PARTS, while the largest part is still longer than one request may
 * carry. Null when no split within those limits exists.
 */
export function splitIntoParts(
  pages: readonly RequestPage[],
  partChars: number = PART_CHARS,
): RequestPage[][] | null {
  const total = charsOf(pages)
  if (total <= partChars) return [[...pages]]

  for (let count = Math.ceil(total / partChars); count <= MAX_PARTS; count++) {
    const largest = smallestLargestPart(pages, count)
    if (largest <= MAX_REQUEST_CHARS) return fillInOrder(pages, largest)
  }
  return null
}

/** How many parts filling them in page order makes, when no part may pass `limit` characters. */
function partsNeeded(pages: readonly RequestPage[], limit: number): number {
  let parts = 1
  let filled = 0
  for (const page of pages) {
    if (filled + page.text.length > limit) {
      parts++
      filled = 0
    }
    filled += page.text.length
  }
  return parts
}

/**
 * The smallest size the largest part can have when the pages go into at most `count` parts, in
 * order. Binary search over that size: filling the parts in page order shows whether a size is
 * enough, and a larger size never needs more parts. A size picked from the average, as a target,
 * can put two long pages together and pass the request limit while a valid split exists.
 */
function smallestLargestPart(pages: readonly RequestPage[], count: number): number {
  let low = Math.max(...pages.map((page) => page.text.length))
  let high = charsOf(pages)
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (partsNeeded(pages, middle) <= count) high = middle
    else low = middle + 1
  }
  return low
}

/**
 * The parts themselves: pages in order, a new part when the next page would pass `limit`. The
 * limit is never below the longest page, so no part is left empty.
 */
function fillInOrder(pages: readonly RequestPage[], limit: number): RequestPage[][] {
  const parts: RequestPage[][] = []
  let current: RequestPage[] = []
  let filled = 0
  for (const page of pages) {
    if (filled + page.text.length > limit) {
      parts.push(current)
      current = []
      filled = 0
    }
    current.push(page)
    filled += page.text.length
  }
  parts.push(current)
  return parts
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
  const retryReasons = [...new Set(metas.flatMap((item) => item.retryReasons ?? []))]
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
    ...(retryReasons.length > 0 ? { retryReasons } : {}),
  }

  return { extraction, meta }
}
