import { fold } from './text'

/**
 * Reading dates the way Polish documents write them: "12.03.2026" (day first, never month
 * first), "1 kwietnia 2026 r.", "wtorek, 24 lutego 2026 r.", "I kwartał 2027 r.". The model quotes
 * the date; this code turns the quote into YYYY-MM-DD and says how precise it is.
 */

/** Polish month names in the genitive ("1 kwietnia") and the nominative ("kwiecień 2026"), folded. */
const MONTHS_GENITIVE = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'wrzesnia',
  'pazdziernika',
  'listopada',
  'grudnia',
]
const MONTHS_NOMINATIVE = [
  'styczen',
  'luty',
  'marzec',
  'kwiecien',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpien',
  'wrzesien',
  'pazdziernik',
  'listopad',
  'grudzien',
]
const MONTHS_ENGLISH = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
const QUARTERS: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
}

export type DatePrecision = 'day' | 'month' | 'quarter'

export interface ParsedDate {
  /** YYYY-MM-DD; a month or a quarter is given as its first day. */
  iso: string
  precision: DatePrecision
}

const pad = (n: number) => String(n).padStart(2, '0')

function isoIfReal(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return real ? `${String(year)}-${pad(month)}-${pad(day)}` : null
}

function monthNumber(word: string): number | null {
  for (const names of [MONTHS_GENITIVE, MONTHS_NOMINATIVE, MONTHS_ENGLISH]) {
    const index = names.indexOf(word)
    if (index >= 0) return index + 1
  }
  return null
}

/** Parses one date phrase; null when it is not a date, or not a real calendar day. */
export function parseDate(phrase: string): ParsedDate | null {
  const text = fold(phrase)
  const day = (iso: string | null): ParsedDate | null => (iso ? { iso, precision: 'day' } : null)

  let match = /(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (match) return day(isoIfReal(Number(match[1]), Number(match[2]), Number(match[3])))

  match = /(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/.exec(text)
  if (match) return day(isoIfReal(Number(match[3]), Number(match[2]), Number(match[1])))

  match = /(?<!\d)(\d{1,2})\s+(\p{L}+)\s+(\d{4})/u.exec(text)
  const monthOfDay = match?.[2] ? monthNumber(match[2]) : null
  if (match && monthOfDay) return day(isoIfReal(Number(match[3]), monthOfDay, Number(match[1])))

  match = /(?<!\p{L})(iv|iii|ii|i|[1-4])\s*(?:kw\.?|kwartal\p{L}*|quarter)\s*(\d{4})/u.exec(text)
  const quarter = match?.[1] ? QUARTERS[match[1]] : undefined
  if (match && quarter) {
    return { iso: `${String(match[2])}-${pad((quarter - 1) * 3 + 1)}-01`, precision: 'quarter' }
  }

  match = /(\p{L}+)\s+(\d{4})/u.exec(text)
  const month = match?.[1] ? monthNumber(match[1]) : null
  if (match && month) return { iso: `${String(match[2])}-${pad(month)}-01`, precision: 'month' }

  return null
}

/** The languages whose month names this module knows; other languages are not checked. */
export const DATE_WORD_LANGUAGES: ReadonlySet<string> = new Set(['pl', 'en'])

/** Words that stand between a number and a year without being a month: "1 kwartał 2027". */
const PERIOD_WORDS: ReadonlySet<string> = new Set([
  'kwartal',
  'kwartale',
  'kwartalu',
  'polrocze',
  'polroczu',
  'quarter',
  'half',
])

/**
 * Dates in prose with a word in place of the month that is no month at all, such as "31 marsz
 * 2028" for "31 marca 2028": a slip of the model that the money check cannot see. Returns each
 * such phrase as written.
 */
export function invalidDateWords(sentence: string): string[] {
  const phrases = sentence.matchAll(/(?<![\p{L}\p{N}])\d{1,2}\s+(\p{L}+)\s+\d{4}(?![\p{L}\p{N}])/gu)
  return [...phrases]
    .filter(([, word]) => {
      const folded = fold(word ?? '')
      return monthNumber(folded) === null && !PERIOD_WORDS.has(folded)
    })
    .map(([phrase]) => phrase)
}
