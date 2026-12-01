import { collapseSpaces, fold } from './text'

/**
 * Reading dates as Polish and English documents write them: "12.03.2026", "1 kwietnia 2026 r.",
 * "wtorek, 24 lutego 2026 r.", "I kwartał 2027 r.", "March 12, 2026", "Q3 2026". A numeric date
 * is read day first; monthFirstReading gives the other reading when the model chose it. The model
 * quotes the date; this code turns the quote into YYYY-MM-DD and says how precise it is.
 */

/** Polish month names, genitive ("1 kwietnia") and nominative ("kwiecień 2026"), folded. */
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
/** English month abbreviations, as in "Mar 12, 2026". */
const MONTHS_ENGLISH_SHORT = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
]
/** Polish month abbreviations, as in "30 lis 2026", folded. */
const MONTHS_POLISH_SHORT = [
  'sty',
  'lut',
  'mar',
  'kwi',
  'maj',
  'cze',
  'lip',
  'sie',
  'wrz',
  'paz',
  'lis',
  'gru',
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

const pad = (value: number) => String(value).padStart(2, '0')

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
  const short = MONTHS_ENGLISH_SHORT.indexOf(word === 'sept' ? 'sep' : word)
  if (short >= 0) return short + 1
  const polishShort = MONTHS_POLISH_SHORT.indexOf(word)
  return polishShort >= 0 ? polishShort + 1 : null
}

/** Parses one date phrase; null when it is not a date, or not a real calendar day. */
export function parseDate(phrase: string): ParsedDate | null {
  const text = fold(phrase)
  const day = (iso: string | null): ParsedDate | null => (iso ? { iso, precision: 'day' } : null)

  let match = /(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (match) return day(isoIfReal(Number(match[1]), Number(match[2]), Number(match[3])))

  // Numeric dates are read day first, as in Poland and most of Europe: 12.03.2026, 12-03-2026.
  match = /(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)/.exec(text)
  if (match) return day(isoIfReal(Number(match[3]), Number(match[2]), Number(match[1])))

  // "12 marca 2026 r.", "12. marca 2026", "12-go marca 2026", "12 March 2026", "12th of March, 2026"
  match =
    /(?<!\d)(\d{1,2})(?:st|nd|rd|th|-go)?\.?\s+(?:(?:day\s+)?of\s+)?(\p{L}+)\.?,?\s+(\d{4})/u.exec(
      text,
    )
  const monthOfDay = match?.[2] ? monthNumber(match[2]) : null
  if (match && monthOfDay) return day(isoIfReal(Number(match[3]), monthOfDay, Number(match[1])))

  // "March 12, 2026", "Mar. 12th 2026"
  match = /(\p{L}+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/u.exec(text)
  const monthFirst = match?.[1] ? monthNumber(match[1]) : null
  if (match && monthFirst) return day(isoIfReal(Number(match[3]), monthFirst, Number(match[2])))

  // "Q3 2026", "Q3/2026", "3Q 2026"
  match = /(?<!\p{L})(?:q([1-4])|([1-4])q)\s*[/-]?\s*(\d{4})/u.exec(text)
  const quarterNumber = Number(match?.[1] ?? match?.[2])
  if (match && quarterNumber) {
    return {
      iso: `${String(match[3])}-${pad((quarterNumber - 1) * 3 + 1)}-01`,
      precision: 'quarter',
    }
  }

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

/**
 * The ways a text writes one calendar day, in every form parseDate reads: a form missing here is
 * a day that readDate cannot find in a quote naming two of them.
 */
const DAY_PHRASES = [
  /\d{4}-\d{2}-\d{2}/gu,
  /(?<!\d)\d{1,2}[./-]\d{1,2}[./-]\d{4}(?!\d)/gu,
  /(?<!\d)\d{1,2}(?:st|nd|rd|th|-go)?\.?\s(?:(?:day\s)?of\s)?\p{L}+\.?,?\s\d{4}(?:\sr\.)?/gu,
  /\p{L}+\.?\s\d{1,2}(?:st|nd|rd|th)?,?\s\d{4}/gu,
]

/**
 * Every calendar day a text names, with the words it first names it in. The model sometimes
 * quotes a date in a form of its own, "03.06.2024" where the document says "3 czerwca 2024 r.":
 * the day is still the document's, and these are its words.
 */
export function dayMentions(text: string): Map<string, string> {
  const flatText = collapseSpaces(text)
  const mentions = DAY_PHRASES.flatMap((pattern) => [...flatText.matchAll(pattern)]).sort(
    (first, second) => first.index - second.index,
  )
  const days = new Map<string, string>()
  for (const [phrase] of mentions) {
    const parsed = parseDate(phrase)
    if (parsed?.precision === 'day' && !days.has(parsed.iso)) days.set(parsed.iso, phrase)
  }
  return days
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

/** The first three letters of every month name: a slip keeps them ("marsz"), "9 miesięcy" does not. */
const MONTH_STEMS = [
  ...new Set(
    [...MONTHS_GENITIVE, ...MONTHS_NOMINATIVE, ...MONTHS_ENGLISH].map((name) =>
      fold(name).slice(0, 3),
    ),
  ),
]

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
      return (
        monthNumber(folded) === null &&
        !PERIOD_WORDS.has(folded) &&
        MONTH_STEMS.some((monthStem) => folded.startsWith(monthStem))
      )
    })
    .map(([phrase]) => phrase)
}

/**
 * The other way to read a numeric date when both its first numbers could be the month: 03/12/2026
 * is 3 December day first, and 12 March month first, as in the United States. The app reads day
 * first; when the model read such a date the other way, its reading is the one the document meant.
 */
export function monthFirstReading(phrase: string): string | null {
  const match = /(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)/.exec(fold(phrase))
  if (!match) return null
  const [first, second] = [Number(match[1]), Number(match[2])]
  return first <= 12 && second <= 12 && first !== second
    ? isoIfReal(Number(match[3]), first, second)
    : null
}
