import { describe, expect, it } from 'vitest'
import {
  bareFigures,
  isBareFigure,
  moneyGrounded,
  moneyMentions,
  namesCurrency,
  normalizeCurrency,
  parseAmount,
} from './money'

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

describe('Polish words for thousands, millions and billions', () => {
  it.each([
    ['2,5 miliona złotych', 2_500_000, 'PLN'],
    ['350 tysięcy złotych', 350_000, 'PLN'],
    ['1,2 miliarda złotych', 1_200_000_000, 'PLN'],
    ['2 miliony zł', 2_000_000, 'PLN'],
    ['5 tysięcy euro', 5000, 'EUR'],
  ])('reads "%s" as %d %s', (quote, value, currency) => {
    expect(parseAmount(quote)).toEqual({ value, currency })
  })

  it('finds such an amount in a text, so a summary writing «2,5 mln zł» is grounded', () => {
    expect(moneyMentions('Budżet projektu wynosi 2,5 miliona złotych.')).toEqual(
      new Set(['250000000|PLN']),
    )
  })
})

describe('a currency written before an amount', () => {
  it('belongs to that amount, not to the number before it', () => {
    expect(moneyMentions('Consulting 25 $150.00 $3,750.00')).toEqual(
      new Set(['15000|USD', '375000|USD']),
    )
  })

  it('still lets a Polish row have a count after the currency', () => {
    expect(moneyMentions('Szkolenie 3 200,00 zł 2 sesje 6 400,00 zł')).toEqual(
      new Set(['320000|PLN', '640000|PLN']),
    )
  })

  it('reads a footnote mark that pdf.js joins onto «zł» as a mark, not as an amount', () => {
    expect(moneyMentions('wynagrodzenie 12 500,00 zł1\nnetto; kara 500,00 zł2 za dzień')).toEqual(
      new Set(['1250000|PLN', '50000|PLN']),
    )
  })
})

describe('namesCurrency', () => {
  it('finds the currency the model gave in the quote itself, by its code or by a word', () => {
    expect(namesCurrency('AUD 1,250.00', 'AUD')).toBe(true)
    expect(namesCurrency('5 000,00 SEK', 'SEK')).toBe(true)
    expect(namesCurrency('2 000 dolarów', 'USD')).toBe(true)
    expect(namesCurrency('2,000 dollars', 'CAD')).toBe(true)
    expect(namesCurrency('1 200 franków', 'CHF')).toBe(true)
  })

  it('does not take another currency, a unit or a code inside a word for that currency', () => {
    expect(namesCurrency('5 000,00 SEK', 'NOK')).toBe(false)
    expect(namesCurrency('2 000 dolarów', 'GBP')).toBe(false)
    expect(namesCurrency('10 MB', 'PLN')).toBe(false)
    expect(namesCurrency('12 BAUDS', 'AUD')).toBe(false)
    expect(namesCurrency('10 MB', 'MB')).toBe(false)
  })
})

describe('a long run of digit groups', () => {
  it('is read in linear time: a crafted text must not freeze the tab', () => {
    const started = performance.now()
    moneyMentions('123 '.repeat(15_000))

    expect(performance.now() - started).toBeLessThan(300)
  })
})

describe('bareFigures and moneyGrounded', () => {
  it('take figures with two decimals, not counts, years, percentages or dates', () => {
    expect(
      bareFigures('Razem 55 350,00 23% 12 730,50; 12,50%; data 12.03.2026; 1 sztuka; rok 2026'),
    ).toEqual(new Set([5_535_000, 1_273_050]))
  })

  it('take no figure with a currency or a unit next to it: such a figure is no bare cell', () => {
    expect(
      bareFigures(
        'Licencja 1,00 szt. 4 500,00 4 500,00 23% 5 535,00\n' +
          'Wdrożenie 8,00 godz. 240,00\n' +
          'Kaucja EUR 12 500,00; czynsz 3 400,00 zł; prowizja 2,50 %; zwrot €1 250,00',
      ),
    ).toEqual(new Set([450_000, 553_500, 24_000]))
  })

  it('take a figure that a line break splits as one figure, as amountMentions does', () => {
    expect(bareFigures('Razem netto 55\n350,00 23% 12 730,50')).toEqual(
      new Set([5_535_000, 1_273_050]),
    )
  })

  it('ground a prose amount stated next to a currency or as a bare figure, and nothing else', () => {
    const documentMoney = new Set(['6808050|PLN'])
    const bare = new Set([5_535_000])

    expect(moneyGrounded('6808050|PLN', documentMoney, bare)).toBe(true)
    expect(moneyGrounded('5535000|PLN', documentMoney, bare)).toBe(true)
    expect(moneyGrounded('100|PLN', documentMoney, bare)).toBe(false)
  })
})
