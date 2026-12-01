import { collapseSpaces } from './text'

/**
 * Reading money as Polish and English documents write it: "184 500,00 zł", "4,2 mln zł",
 * "1,15 zł/km", "2 150 EUR", "EUR 40", "$1,234.56", "USD 12,500", "€2.5m". The model quotes the
 * amount; this code, not the model, turns the quote into a number and an ISO 4217 code.
 */

const CURRENCY_ALIASES: readonly (readonly [RegExp, string])[] = [
  [/^(pln|zł\.?|zl|złotych|złote|złoty|złotego)$/iu, 'PLN'],
  [/^(eur|€|euro)$/iu, 'EUR'],
  [/^(usd|\$|us\$)$/iu, 'USD'],
  [/^(gbp|£)$/iu, 'GBP'],
  [/^(chf)$/iu, 'CHF'],
  [/^(czk|kč)$/iu, 'CZK'],
]

/** Currency symbols and words that may stand next to an amount, as a regex alternative. */
const CURRENCY = String.raw`(?:zł\.?|zl|PLN|złotych|złote|złoty|złotego|EUR|€|euro|USD|US\$|\$|GBP|£|CHF|CZK|Kč)`

/**
 * A number with its thousands grouped by spaces, dots or commas before exactly three digits
 * ("184 500", "1.234", "12,500"), and an optional decimal part of one or two digits after a comma
 * or a dot. Money never has three decimals, which is what tells "12,500" from "12,50". At most five
 * groups of thousands: no amount needs more, and the bound keeps the search linear on a long run
 * of digit groups, which took seconds on a crafted text before.
 */
const NUMBER = String.raw`\d{1,3}(?:[ .,]\d{3}){1,5}(?:[,.]\d{1,2})?|\d+(?:[,.]\d{1,2})?`

/**
 * "4,2 mln", "3 tys.", "2,5 miliona", "350 tysięcy", "€2.5m", "$3bn", "1.2 million"; never the "m"
 * of "m2" or of "mies.".
 */
const MULTIPLIER = String.raw`(?:thousand|million|billion|tysiąc|tysiąca|tysiące|tysięcy|milion|miliona|miliony|milionów|miliard|miliarda|miliardy|miliardów|tys\.?|mln\.?|mld\.?|bn|mn|k|m)(?![\p{L}\p{N}])`
const MULTIPLIER_VALUES: Record<string, number> = {
  tysiąc: 1e3,
  tysiąca: 1e3,
  tysiące: 1e3,
  tysięcy: 1e3,
  milion: 1e6,
  miliona: 1e6,
  miliony: 1e6,
  milionów: 1e6,
  miliard: 1e9,
  miliarda: 1e9,
  miliardy: 1e9,
  miliardów: 1e9,
  tys: 1e3,
  thousand: 1e3,
  k: 1e3,
  mln: 1e6,
  million: 1e6,
  mn: 1e6,
  m: 1e6,
  mld: 1e9,
  billion: 1e9,
  bn: 1e9,
}

/** The ISO 4217 codes the JavaScript runtime knows: three capital letters alone prove nothing. */
const ISO_4217 = new Set(Intl.supportedValuesOf('currency'))

/** Maps "zł", "złotych", "€" and the like to an ISO 4217 code; null when it is not a currency. */
export function normalizeCurrency(raw: string): string | null {
  const token = raw.trim()
  for (const [pattern, code] of CURRENCY_ALIASES) {
    if (pattern.test(token)) return code
  }
  return ISO_4217.has(token) ? token : null
}

/**
 * The last separator followed by one or two digits is the decimal point; every other separator
 * groups thousands. "1,234.56", "1.234,56", "184 500,00" and "12,500" all read correctly.
 */
function toNumber(written: string): number {
  const decimal = /[,.](\d{1,2})$/.exec(written)
  const whole = (decimal ? written.slice(0, decimal.index) : written).replace(/[ .,]/g, '')
  return Number(decimal ? `${whole}.${decimal[1] ?? ''}` : whole)
}

/** Money compares as whole cents, because 1.15 * 100 is 114.99999999999999 in JavaScript. */
export function toCents(value: number): number {
  return Math.round(value * 100)
}

export interface ParsedAmount {
  value: number
  /** ISO 4217, or null when the quote has no currency (a bare table cell). */
  currency: string | null
}

/** Parses the first amount in a quote such as "184 500,00 zł netto". */
export function parseAmount(quote: string): ParsedAmount | null {
  const pattern = new RegExp(
    String.raw`(${CURRENCY})?\s*(${NUMBER})\s*(${MULTIPLIER})?\s*(${CURRENCY})?`,
    'iu',
  )
  const match = pattern.exec(collapseSpaces(quote))
  if (!match?.[2]) return null

  const [, before, number, multiplier, after] = match
  const scale = multiplier ? (MULTIPLIER_VALUES[multiplier.replace('.', '').toLowerCase()] ?? 1) : 1
  const value = toCents(toNumber(number) * scale) / 100
  const currencyWord = before ?? after
  return Number.isFinite(value)
    ? { value, currency: currencyWord ? normalizeCurrency(currencyWord) : null }
    : null
}

/**
 * Is the quote a figure standing alone ("55 350,00", "2,5 mln")? That is how a table cell is
 * written when the table states its currency once. Only such a quote may take the currency the
 * model read from the table: "10 MB" or "360 px" is a number with a unit, not an amount of money.
 */
export function isBareFigure(quote: string): boolean {
  return new RegExp(String.raw`^-?(?:${NUMBER})(?: ?(?:${MULTIPLIER}))?$`, 'iu').test(
    collapseSpaces(quote),
  )
}

/**
 * Currency words this module does not read as one currency, with the codes each may stand for:
 * "dollars" is USD, AUD or CAD, and the model says which.
 */
const CURRENCY_WORDS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/^(dolar|dollar)/u, ['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD']],
  [/^(funt|pound)/u, ['GBP']],
  [/^(frank|franc)/u, ['CHF']],
  [/^(koron|korun|kron)/u, ['CZK', 'SEK', 'NOK', 'DKK', 'ISK']],
  [/^forint/u, ['HUF']],
  [/^(hrywn|hryvn)/u, ['UAH']],
  [/^(jen|jeny|jenów|yen)$/u, ['JPY']],
]

/**
 * Does the quote itself name the currency the model gave it, by its code ("AUD 1,250.00",
 * "5 000,00 SEK") or by a word ("2 000 dolarów")? Then the model only says which currency the
 * quote means. A number with a unit ("10 MB") names none.
 */
export function namesCurrency(quote: string, currency: string): boolean {
  const code = normalizeCurrency(currency)
  if (!code) return false
  if (new RegExp(String.raw`(?<!\p{L})${code}(?!\p{L})`, 'u').test(quote)) return true
  const words = quote.toLowerCase().match(/\p{L}+/gu) ?? []
  return words.some((word) =>
    CURRENCY_WORDS.some(([pattern, codes]) => pattern.test(word) && codes.includes(code)),
  )
}

/** How two amounts are compared: the value in cents and the currency code, as in "1250000|PLN". */
export function moneyKey(value: number, currency: string): string {
  return `${String(toCents(value))}|${currency}`
}

/**
 * Every amount in a text that has a currency next to it, by its moneyKey, with the words the text
 * first writes it in. The model sometimes quotes an amount in a form of its own; the amount is
 * still the document's if its key is here, and these are the document's words for it.
 */
export function amountMentions(text: string): Map<string, string> {
  // A symbol runs straight into the next amount («25 $150.00»), so no digit may follow it. After a
  // word or a code a digit is a footnote mark that pdf.js joins on («12 500,00 zł1»).
  const pattern = new RegExp(
    String.raw`(?<![\d,.])(${NUMBER})\s?(${MULTIPLIER})?\s?(?:netto\s|brutto\s)?(${CURRENCY})(?!\p{L})(?!(?<=[$€£])\d)|(${CURRENCY})\s?(${NUMBER})(?:\s?(${MULTIPLIER}))?(?![\d/])`,
    'giu',
  )
  const found = new Map<string, string>()
  for (const [phrase] of collapseSpaces(text).matchAll(pattern)) {
    const parsed = parseAmount(phrase)
    if (!parsed?.currency) continue
    const key = moneyKey(parsed.value, parsed.currency)
    if (!found.has(key)) found.set(key, phrase)
  }
  return found
}

/**
 * The moneyKey of every amount in a text. Used to check that a figure the model wrote in the
 * summary is a figure the document states.
 */
export function moneyMentions(text: string): Set<string> {
  return new Set(amountMentions(text).keys())
}

/** Units a quantity column writes after its figure: "1,00 szt.", "8,00 godz.", "120,00 m²". */
const QUANTITY_UNIT = String.raw`(?:szt|godz|kpl|usł|op|h|kg|km|mb|m2|m²)(?![\p{L}\p{N}])`

/**
 * Figures shaped like money but written without a currency, as table cells are ("55 350,00"), by
 * their value in cents. Only figures with two decimals count: a bare "1" or "2026" is no amount,
 * and a date such as 12.03.2026 is not read as 12,03. A figure with a currency next to it is no
 * bare cell, and neither is a quantity with its unit («1,00 szt.»): neither may ground prose money.
 */
export function bareFigures(text: string): Set<number> {
  const pattern = /(?<![\d,.])\d{1,3}(?:[ .,]\d{3}){0,5}[,.]\d{2}(?![\d%]|[.,]\d)/gu
  const currencyBefore = new RegExp(String.raw`(?<!\p{L})${CURRENCY} ?$`, 'iu')
  const currencyOrUnitAfter = new RegExp(
    String.raw`^ ?(?:${CURRENCY}(?!\p{L})|%|${QUANTITY_UNIT})`,
    'iu',
  )
  // Read like amountMentions reads: a figure that a line break splits ("13\n100,00") is one figure.
  const flat = collapseSpaces(text)
  const found = new Set<number>()
  for (const { 0: figure, index } of flat.matchAll(pattern)) {
    const before = flat.slice(Math.max(0, index - 10), index)
    const after = flat.slice(index + figure.length, index + figure.length + 10)
    if (currencyBefore.test(before) || currencyOrUnitAfter.test(after)) continue
    found.add(toCents(toNumber(figure)))
  }
  return found
}

/**
 * Is an amount named in prose stated by the document: next to a currency, or as a bare figure of
 * a table whose currency the table states once ("55 350,00" under «Waluta: PLN»)?
 */
export function moneyGrounded(
  key: string,
  documentMoney: ReadonlySet<string>,
  bare: ReadonlySet<number>,
): boolean {
  return documentMoney.has(key) || bare.has(Number(key.split('|')[0]))
}
