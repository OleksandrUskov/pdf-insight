/** Polish formatting helpers for numbers, sizes and counted nouns. */

const decimal = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })
const pluralRules = new Intl.PluralRules('pl-PL')

export function formatNumber(value: number): string {
  return decimal.format(value)
}

/** "10,5 MB". Rounded up to a tenth where a size is compared with a limit, so 10 MB + 1 byte is "10,1 MB". */
export function formatMegabytes(bytes: number, rounding: 'nearest' | 'up' = 'nearest'): string {
  const megabytes = bytes / 1024 / 1024
  return `${decimal.format(rounding === 'up' ? Math.ceil(megabytes * 10) / 10 : megabytes)} MB`
}

interface NounForms {
  /** 1 strona */
  one: string
  /** 2–4, 22–24…: strony */
  few: string
  /** 5–21, 25–31…: stron */
  many: string
}

/** "1 strona", "3 strony", "12 stron": Polish nouns change with the number in front of them. */
export function countOf(count: number, forms: NounForms): string {
  const rule = pluralRules.select(count)
  const noun = rule === 'one' ? forms.one : rule === 'few' ? forms.few : forms.many
  return `${formatNumber(count)} ${noun}`
}

export const PAGE_FORMS: NounForms = { one: 'strona', few: 'strony', many: 'stron' }
export const CHARACTER_FORMS: NounForms = { one: 'znak', few: 'znaki', many: 'znaków' }
export const ATTEMPT_FORMS: NounForms = { one: 'próba', few: 'próby', many: 'prób' }

/** "4", "4 i 7", "4, 7 i 9": a list the way a Polish sentence says it. */
export function listInPolish(items: readonly string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} i ${items.at(-1) ?? ''}`
}
