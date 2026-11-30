import type { AnalyzeResponse } from '../../../shared/api'
import { validateAnalysis, type Analysis, type ResultMeta } from '../../../shared/analysis-schema'
import { dayMentions, monthFirstReading, parseDate } from '../../../shared/dates'
import { findInjectionLines, withoutInjectionLines } from '../../../shared/injection'
import {
  amountMentions,
  moneyKey,
  moneyMentions,
  normalizeCurrency,
  parseAmount,
} from '../../../shared/money'
import { fold, squash } from '../../../shared/text'
import type { ExtractedDocument } from '../pdf/extract-text'

/**
 * Turns the model's extraction into the result the user sees and downloads. The model is treated
 * as an untrusted extractor and the document as the source of truth:
 * - an amount, a date or a name is kept only if the document really contains it, searched in the
 *   text with any instructions aimed at an AI blanked out, so a figure planted there never counts;
 * - numbers, currencies and dates are read from the model's quote by code, not taken from the
 *   model's own conversion;
 * - what the app knows exactly (file name, page count) comes from the app;
 * - the result is validated against the brief's schema before anything is shown.
 */

export class ResultError extends Error {
  constructor(problems: string) {
    super(problems)
    this.name = 'ResultError'
  }
}

type Dropped = ResultMeta['dropped'][number]
type ExtractedAmount = AnalyzeResponse['extraction']['amounts'][number]

const isWordCharacter = (char: string | undefined) =>
  char !== undefined && /[\p{L}\p{N}]/u.test(char)

/**
 * Is the quote written in the document? Compared case- and accent-insensitively with line breaks
 * as spaces, and on word boundaries, so "1 PLN" does not match inside "41 PLN". A long quote may
 * also match with every space removed, for text the PDF broke in an odd place.
 */
export function quoteFound(quote: string, foldedText: string): boolean {
  const needle = fold(quote)
  if (needle.length < 2) return false
  for (let at = foldedText.indexOf(needle); at >= 0; at = foldedText.indexOf(needle, at + 1)) {
    const startsCleanly = !isWordCharacter(needle[0]) || !isWordCharacter(foldedText[at - 1])
    const endsCleanly =
      !isWordCharacter(needle.at(-1)) || !isWordCharacter(foldedText[at + needle.length])
    if (startsCleanly && endsCleanly) return true
  }
  return needle.length >= 8 && foldedText.replace(/\s/g, '').includes(squash(quote))
}

function wordsOf(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** Polish declension changes the end of a name ("Paweł" → "Pawła"), so names compare by stem. */
function stem(word: string): string {
  return word.slice(0, Math.max(3, word.length - 2))
}

/** A person is found when the stems of the first name and the surname stand within three words. */
export function personFound(name: string, textWords: readonly string[]): boolean {
  const tokens = wordsOf(name)
  const first = tokens[0]
  const last = tokens.at(-1)
  if (!first || !last || tokens.length < 2) return false
  return textWords.some(
    (word, position) =>
      word.startsWith(stem(last)) &&
      textWords
        .slice(Math.max(0, position - 3), position + 4)
        .some((near) => near.startsWith(stem(first))),
  )
}

const LEGAL_FORM =
  /\s*(sp\.?\s*z\s*o\.?\s*o\.?|s\.?\s*a\.?|sp\.?\s*k\.?|sp\.?\s*j\.?|gmbh|ltd\.?|inc\.?)$/u

/** An organisation is found when its name without the legal form is in the text. */
export function organizationFound(name: string, foldedText: string): boolean {
  const core = fold(name).replace(LEGAL_FORM, '').trim()
  return core.length >= 2 && foldedText.includes(core)
}

/** A title is kept when at least 80% of its longer words appear in the document. */
function titleFound(title: string, textWords: ReadonlySet<string>): boolean {
  const words = wordsOf(title).filter((word) => word.length >= 3)
  return (
    words.length > 0 && words.filter((word) => textWords.has(word)).length / words.length >= 0.8
  )
}

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const itemKey = key(item)
    if (seen.has(itemKey)) return false
    seen.add(itemKey)
    return true
  })
}

export function buildResult(
  { extraction, meta }: AnalyzeResponse,
  document: ExtractedDocument,
  now: Date = new Date(),
  parts = 1,
): Analysis {
  const fullText = document.pages.map((page) => page.text).join('\n')
  const trustedText = withoutInjectionLines(fullText)
  const foldedText = fold(trustedText)
  const textWords = wordsOf(trustedText)
  const textWordSet = new Set(textWords)
  const documentAmounts = amountMentions(trustedText)
  const documentDays = dayMentions(trustedText)
  const dropped: Dropped[] = []
  const drop = (field: string, value: string, reason: string) => {
    dropped.push({ field, value, reason })
  }

  /** A page the model cites must be a real page number; anything else becomes "unknown". */
  const pageOf = (page: number | null) =>
    page !== null && Number.isInteger(page) && page >= 1 ? page : null

  /** The first page whose text holds the words: for words the app found, not the model. */
  const pageWith = (words: string) =>
    document.pages.find((page) => quoteFound(words, fold(page.text)))?.pageNumber ?? null

  /**
   * The document's own words for an amount the model quoted in a form of its own ("12 500 zł" for
   * "12 500,00 zł"): the same value in the same currency, read from the quote or from the model.
   */
  const amountInOtherWords = (amount: ExtractedAmount) => {
    const quoted = parseAmount(amount.source)
    const currency = normalizeCurrency(amount.currency)
    const keys = [
      quoted?.currency ? moneyKey(quoted.value, quoted.currency) : null,
      currency ? moneyKey(amount.value, currency) : null,
    ]
    return keys.map((key) => (key ? documentAmounts.get(key) : undefined)).find(Boolean) ?? null
  }

  /**
   * The document's own words for a date the model quoted in a form of its own ("03.06.2024" for
   * "3 czerwca 2024 r."): the same day, as the model read it or as its quote reads.
   */
  const dateInOtherWords = (iso: string | null, quote: string) => {
    const days = [iso, parseDate(quote)?.iso]
    return days.map((day) => (day ? documentDays.get(day) : undefined)).find(Boolean) ?? null
  }

  const amounts = extraction.amounts.flatMap((amount) => {
    const quoted = quoteFound(amount.source, foldedText)
    const source = quoted ? amount.source.trim() : amountInOtherWords(amount)
    if (!source) {
      drop('amounts', amount.source, 'not found in the document')
      return []
    }
    if (!amount.context.trim()) {
      drop('amounts', amount.source, 'no description')
      return []
    }
    const parsed = parseAmount(source)
    const currency = parsed?.currency ?? normalizeCurrency(amount.currency)
    if (!currency) {
      drop('amounts', amount.source, 'no ISO 4217 currency')
      return []
    }
    return [
      {
        value: parsed?.value ?? amount.value,
        currency,
        context: amount.context.trim(),
        source,
        page: quoted ? pageOf(amount.page) : pageWith(source),
      },
    ]
  })

  const dates = extraction.dates.flatMap((item) => {
    const quoted = quoteFound(item.source, foldedText)
    const source = quoted ? item.source.trim() : dateInOtherWords(item.date, item.source)
    if (!source) {
      drop('dates', item.source, 'not found in the document')
      return []
    }
    if (!item.context.trim()) {
      drop('dates', item.source, 'no description')
      return []
    }
    const parsed = parseDate(source)
    // A date written in a way the parser does not know keeps the model's reading, if that is a
    // real day; a numeric date the model read month first keeps that reading too.
    const modelDate = parseDate(item.date)?.iso === item.date ? item.date : null
    const iso = parsed
      ? monthFirstReading(source) === modelDate && modelDate
        ? modelDate
        : parsed.iso
      : modelDate
    if (!iso) {
      drop('dates', item.source, 'not a date')
      return []
    }
    const precision = parsed?.iso === iso ? parsed.precision : 'day'
    return [
      {
        date: iso,
        context: item.context.trim(),
        ...(precision === 'day' ? {} : { precision }),
        source,
        page: quoted ? pageOf(item.page) : pageWith(source),
      },
    ]
  })

  const keep = (field: string, names: readonly string[], found: (name: string) => boolean) =>
    uniqueBy(names.map((name) => name.trim()).filter(Boolean), fold).filter((name) => {
      if (found(name)) return true
      drop(field, name, 'not found in the document')
      return false
    })

  const dateSource = extraction.documentDateSource
  const documentDateWords =
    dateSource && quoteFound(dateSource, foldedText)
      ? dateSource
      : dateSource && dateInOtherWords(extraction.documentDate, dateSource)
  const documentDate = documentDateWords ? parseDate(documentDateWords) : null

  const result = {
    document: {
      fileName: document.fileName,
      pages: document.pageCount,
      language: extraction.language,
      type: extraction.type,
      title:
        extraction.title && titleFound(extraction.title, textWordSet) ? extraction.title : null,
      date: documentDate?.precision === 'day' ? documentDate.iso : null,
    },
    summary: extraction.summarySentences
      .map((sentence) => sentence.trim())
      .filter(Boolean)
      .join(' '),
    keyPoints: extraction.keyPoints.map((point) => point.trim()).filter(Boolean),
    entities: {
      organizations: keep('organizations', extraction.organizations, (name) =>
        organizationFound(name, foldedText),
      ),
      people: keep('people', extraction.people, (name) => personFound(name, textWords)),
    },
    amounts: uniqueBy(
      amounts,
      (amount) => `${moneyKey(amount.value, amount.currency)}|${fold(amount.context)}`,
    )
      .map((amount) => ({ amount, at: foldedText.indexOf(fold(amount.source)) }))
      .sort((a, b) => a.at - b.at)
      .map(({ amount }) => amount),
    dates: uniqueBy(dates, (item) => `${item.date}|${fold(item.context)}`).sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    keywords: uniqueBy(
      extraction.keywords.map((keyword) => keyword.trim()).filter(Boolean),
      fold,
    ).slice(0, 10),
    meta: {
      generatedAt: now.toISOString(),
      ...meta,
      pagesWithoutText: document.pages
        .filter((page) => page.source === 'none')
        .map((page) => page.pageNumber),
      ocrPages: document.pages
        .filter((page) => page.source === 'ocr')
        .map((page) => page.pageNumber),
      injectionPages: [
        ...new Set([
          ...findInjectionLines(
            document.pages.map((page) => ({ page: page.pageNumber, text: page.text })),
          ).map((line) => line.page),
          ...extraction.injectionAttempts.flatMap((attempt) =>
            attempt.page ? [attempt.page] : [],
          ),
        ]),
      ].sort((a, b) => a - b),
      dropped,
      unverifiedSentences: [...extraction.summarySentences, ...extraction.keyPoints].filter(
        (sentence) => [...moneyMentions(sentence)].some((money) => !documentAmounts.has(money)),
      ),
      ...(parts > 1 ? { parts } : {}),
    },
  }

  const validated = validateAnalysis(result)
  if (!validated.success) throw new ResultError(validated.error)
  return validated.data
}
