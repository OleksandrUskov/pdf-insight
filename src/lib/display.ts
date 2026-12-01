import type { Analysis, DocumentType, FallbackReason } from '../../shared/analysis-schema'

/** How results are written for a Polish reader; the JSON itself stays in ISO formats. */

const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  faktura: 'Faktura',
  umowa: 'Umowa',
  oferta: 'Oferta',
  raport: 'Raport',
  inne: 'Inny dokument',
}

export function documentTypeLabel(type: DocumentType): string {
  return DOCUMENT_TYPE_LABELS[type]
}

export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['pl'], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/**
 * For display only: a no-break space inside a number ("184 500,00"), between a number and its
 * currency, and between a year and «r.», so a narrow screen never ends a line with "184" and starts
 * the next with "500,00 zł", nor puts «r.» alone at the start of a line. The JSON keeps the text
 * exactly as the model wrote it.
 */
export function keepNumbersTogether(text: string): string {
  return text
    .replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')
    .replace(/(\d) (?=(?:zł|PLN|EUR|USD|GBP|CHF|€|\$)(?!\p{L}))/gu, '$1\u00a0')
    .replace(/(\d{4}) (?=r\.)/g, '$1\u00a0')
}

/**
 * Polish formatting leaves four-digit amounts ungrouped ("9225,00 zł"), which reads badly in a
 * column next to "184 500,00 zł"; every amount is grouped here.
 */
export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('pl-PL', {
      style: 'currency',
      currency,
      useGrouping: 'always',
    }).format(value)
  } catch {
    return `${new Intl.NumberFormat('pl-PL', { useGrouping: 'always' }).format(value)} ${currency}`
  }
}

/** "30 lis 2026, 16:40": when a result was saved, in the reader's time zone. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  )
}

const QUARTER_NUMERALS = ['I', 'II', 'III', 'IV']

type DateItem = Analysis['dates'][number]

export function formatDate(iso: string, precision: DateItem['precision'] = 'day'): string {
  const date = new Date(`${iso}T00:00:00Z`)
  if (precision === 'quarter') {
    return `${QUARTER_NUMERALS[Math.floor(date.getUTCMonth() / 3)] ?? ''} kw. ${String(date.getUTCFullYear())}`
  }
  const options: Intl.DateTimeFormatOptions =
    precision === 'month'
      ? { month: 'long', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
  return new Intl.DateTimeFormat('pl-PL', options).format(date)
}

const FALLBACK_REASON_TEXT: Record<FallbackReason, string> = {
  quota: 'bo wyczerpał się limit zapytań do Gemini',
  timeout: 'bo Gemini nie odpowiedziało na czas',
  error: 'bo Gemini było niedostępne',
}

/** Why the fallback model answered, completing "Odpowiedział model zapasowy, …". */
export function fallbackReasonText(reason: FallbackReason): string {
  return FALLBACK_REASON_TEXT[reason]
}
