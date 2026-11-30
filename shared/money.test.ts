import { describe, expect, it } from 'vitest'
import { isBareFigure, moneyMentions, normalizeCurrency, parseAmount } from './money'

describe('isBareFigure', () => {
  it.each(['55 350,00', '12 730,50', '2,5 mln', '1 234 567,89', ' 840 '])(
    'sees "%s" as a figure standing alone, as a table cell is written',
    (quote) => {
      expect(isBareFigure(quote)).toBe(true)
    },
  )

  it.each(['10 MB', '360 px', '30 sekund', '0,2%', '120 użytkowników', 'Razem 55 350,00'])(
    'sees "%s" as more than a figure',
    (quote) => {
      expect(isBareFigure(quote)).toBe(false)
    },
  )
})

describe('parseAmount', () => {
  it.each([
    ['184 500,00 zł', 184500, 'PLN'],
    ['184 500,00\nzł netto', 184500, 'PLN'],
    ['2 500 000,00 zł', 2500000, 'PLN'],
    ['4,2 mln zł', 4200000, 'PLN'],
    ['1,15 zł/km', 1.15, 'PLN'],
    ['2 150 EUR', 2150, 'EUR'],
    ['EUR 40', 40, 'EUR'],
    ['$890', 890, 'USD'],
    ['12 300,00 PLN', 12300, 'PLN'],
  ])('reads "%s" as %d %s', (quote, value, currency) => {
    expect(parseAmount(quote)).toEqual({ value, currency })
  })

  it('reads a table cell without a currency as a number with no currency', () => {
    expect(parseAmount('12 730,50')).toEqual({ value: 12730.5, currency: null })
  })

  it('finds nothing in a quote without a number', () => {
    expect(parseAmount('brak kwoty')).toBeNull()
  })
})

describe('normalizeCurrency', () => {
  it.each([
    ['zł', 'PLN'],
    ['zł.', 'PLN'],
    ['złotych', 'PLN'],
    ['€', 'EUR'],
    ['USD', 'USD'],
  ])('maps %s to %s', (raw, code) => {
    expect(normalizeCurrency(raw)).toBe(code)
  })

  it('refuses three capital letters that are not a currency', () => {
    expect(normalizeCurrency('XYZ')).toBeNull()
    expect(normalizeCurrency('NIP')).toBeNull()
  })
})

describe('moneyMentions', () => {
  const text = `Wynagrodzenie 184 500,00 zł netto. Licencje: 2 150 EUR rocznie.
Abonament (295
200,00 zł za 24 miesiące). Pozycja 55 350,00 bez waluty. § 1 ust. 2.`

  it('collects every amount that stands next to a currency, even across a line break', () => {
    expect(moneyMentions(text)).toEqual(new Set(['18450000|PLN', '215000|EUR', '29520000|PLN']))
  })

  it('ignores numbers without a currency, such as paragraph numbers and table cells', () => {
    expect([...moneyMentions(text)].some((key) => key.startsWith('5535000'))).toBe(false)
    expect([...moneyMentions(text)].some((key) => key.startsWith('100|'))).toBe(false)
  })
})

describe('English amounts', () => {
  it.each([
    ['$1,234.56', 1234.56, 'USD'],
    ['USD 12,500', 12500, 'USD'],
    ['1,234,567.89 USD', 1234567.89, 'USD'],
    ['€2.5m', 2500000, 'EUR'],
    ['$3bn', 3000000000, 'USD'],
    ['1.2 million EUR', 1200000, 'EUR'],
    ['GBP 40k', 40000, 'GBP'],
  ])('reads %s as %d %s', (quote, value, currency) => {
    expect(parseAmount(quote)).toEqual({ value, currency })
  })

  it('still reads Polish amounts, whose comma is the decimal point', () => {
    expect(parseAmount('1.234,56 zł')).toEqual({ value: 1234.56, currency: 'PLN' })
    expect(parseAmount('4,2 mln zł')).toEqual({ value: 4200000, currency: 'PLN' })
    expect(parseAmount('12 300 zł/mies.')).toEqual({ value: 12300, currency: 'PLN' })
  })

  it('finds English amounts in prose with their multiplier', () => {
    expect([...moneyMentions('A fee of €2.5m and $1,234.56.')]).toEqual([
      '250000000|EUR',
      '123456|USD',
    ])
  })
})

describe('words and grosze', () => {
  it.each([
    ['2,5 tys. zł', 2500],
    ['1,2 mld zł', 1_200_000_000],
    ['3 mln zł', 3_000_000],
    ['EUR 1,5 mln', 1_500_000],
  ])('reads %s as %d', (quote, value) => {
    expect(parseAmount(quote)?.value).toBe(value)
  })

  it('does not take the grosze written as 00/100 for an amount', () => {
    const money = moneyMentions(
      'Słownie: cztery tysiące pięćset złotych 00/100, a odsetki złotych 50/100.',
    )

    expect([...money]).toEqual([])
  })
})
