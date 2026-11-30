import { collapseSpaces } from './text'

/**
 * Reading money the way Polish documents write it: "184 500,00 zł", "4,2 mln zł", "1,15 zł/km",
 * "2 150 EUR", "EUR 40", "$890". The model quotes the amount; this code, not the model, turns the
 * quote into a number and an ISO 4217 code.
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
 * A number as Polish documents write it: thousands separated by spaces or dots before exactly
 * three digits, an optional decimal part after a comma or a dot.
 */
const NUMBER = String.raw`\d{1,3}(?:[ .]\d{3})+(?:[,.]\d{1,2})?|\d+(?:[,.]\d{1,2})?`

const MULTIPLIER = String.raw`(?:tys\.?|mln\.?|mld\.?)`
const MULTIPLIER_VALUES: Record<string, number> = { tys: 1e3, mln: 1e6, mld: 1e9 }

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

function toNumber(written: string): number {
  // Separators followed by exactly three digits group thousands; what is left is the decimal part.
  return Number(written.replace(/[ .](?=\d{3}(?:\D|$))/g, '').replace(',', '.'))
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
 * Every amount in a text that has a currency next to it, as "cents|CODE" keys. Used to check that
 * a figure the model wrote in the summary is a figure the document states.
 */
export function moneyMentions(text: string): Set<string> {
  const pattern = new RegExp(
    String.raw`(?<![\d,.])(${NUMBER})\s?(${MULTIPLIER})?\s?(?:netto\s|brutto\s)?(${CURRENCY})(?!\p{L})|(${CURRENCY})\s?(${NUMBER})(?![\d])`,
    'giu',
  )
  const found = new Set<string>()
  for (const match of collapseSpaces(text).matchAll(pattern)) {
    const parsed = parseAmount(match[0])
    if (parsed?.currency) found.add(`${String(toCents(parsed.value))}|${parsed.currency}`)
  }
  return found
}
