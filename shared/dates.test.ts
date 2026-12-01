import { describe, expect, it } from 'vitest'
import { dayMentions, invalidDateWords, monthFirstReading, parseDate } from './dates'

describe('parseDate', () => {
  it.each([
    ['12.03.2026', '2026-03-12'],
    ['zawarta w dniu 12.03.2026 r.', '2026-03-12'],
    ['1 kwietnia 2026 r.', '2026-04-01'],
    ['wtorek, 24 lutego 2026 r.', '2026-02-24'],
    ['31 grudnia 2025 r.', '2025-12-31'],
    ['2026-10-12', '2026-10-12'],
  ])('reads "%s" as the day %s', (phrase, iso) => {
    expect(parseDate(phrase)).toEqual({ iso, precision: 'day' })
  })

  it('reads numeric dates day first, the Polish way', () => {
    expect(parseDate('05.03.2026')?.iso).toBe('2026-03-05')
  })

  it('reads a quarter as its first day and says it is a quarter', () => {
    expect(parseDate('I kwartał 2027 r.')).toEqual({ iso: '2027-01-01', precision: 'quarter' })
  })

  it('reads a month without a day as the first of the month', () => {
    expect(parseDate('marzec 2026')).toEqual({ iso: '2026-03-01', precision: 'month' })
  })

  it.each(['31.02.2026', '30 lutego 2026', 'brak daty'])('refuses "%s"', (phrase) => {
    expect(parseDate(phrase)).toBeNull()
  })
})

describe('invalidDateWords', () => {
  it('finds a date whose month word is no month', () => {
    expect(invalidDateWords('Umowa obowiązuje do 31 marsz 2028 r.')).toEqual(['31 marsz 2028'])
  })

  it('accepts real months in Polish and English, in any case', () => {
    for (const sentence of [
      'Umowa obowiązuje do 31 marca 2028 r.',
      'Od 1 kwietnia 2027 r. opłata rośnie.',
      'Payment is due by 1 March 2027.',
      'Raport za LISTOPAD 2026.',
    ]) {
      expect(invalidDateWords(sentence)).toEqual([])
    }
  })

  it('accepts periods and leaves amounts alone', () => {
    expect(invalidDateWords('Start w 1 kwartale 2027 r., budżet 12 500,00 zł.')).toEqual([])
  })
})

describe('English and numeric dates', () => {
  it.each([
    ['March 12, 2026', '2026-03-12', 'day'],
    ['Sept 1, 2026', '2026-09-01', 'day'],
    ['12th March 2026', '2026-03-12', 'day'],
    ['12-03-2026', '2026-03-12', 'day'],
    ['Q3 2026', '2026-07-01', 'quarter'],
    ['3Q 2026', '2026-07-01', 'quarter'],
  ])('reads %s as %s', (phrase, iso, precision) => {
    expect(parseDate(phrase)).toEqual({ iso, precision })
  })

  it('offers the month-first reading only when a numeric date can be read both ways', () => {
    expect(monthFirstReading('03/12/2026')).toBe('2026-03-12')
    expect(monthFirstReading('25/12/2026')).toBeNull()
    expect(monthFirstReading('12 marca 2026')).toBeNull()
  })
})

describe('dayMentions', () => {
  it('finds each day a text names, in words or in numbers, with the words it first uses', () => {
    const days = dayMentions(
      'umowy nr 9/2024 z dnia 3 czerwca 2024 r., rozwiązanej; signed on March 12, 2026; ' +
        'płatne do 15.07.2026, start 2026-09-01, zawarta 12.03.2026',
    )

    expect(Object.fromEntries(days)).toEqual({
      '2024-06-03': '3 czerwca 2024 r.',
      '2026-03-12': 'March 12, 2026',
      '2026-07-15': '15.07.2026',
      '2026-09-01': '2026-09-01',
    })
  })

  it('skips what is not one real calendar day', () => {
    const text = '12 stron 2026, 3 kwartał 2026, kwiecień 2026, 31.02.2026, 31 marsz 2028'

    expect(dayMentions(text).size).toBe(0)
  })

  it('finds a day in each written form parseDate reads', () => {
    const days = dayMentions(
      'the 15th day of April, 2027; od 1. maja 2027 r.; do 31-go marca 2028 r.; 12th of March, 2026',
    )

    expect(Object.fromEntries(days)).toEqual({
      '2027-04-15': '15th day of April, 2027',
      '2027-05-01': '1. maja 2027 r.',
      '2028-03-31': '31-go marca 2028 r.',
      '2026-03-12': '12th of March, 2026',
    })
  })
})

describe('Polish months and quarters', () => {
  it.each([
    ['15 stycznia 2027 r.', '2027-01-15'],
    ['28 lutego 2027', '2027-02-28'],
    ['3 maja 2027', '2027-05-03'],
    ['10 lipca 2027', '2027-07-10'],
    ['31 sierpnia 2027', '2027-08-31'],
    ['30 lis 2026', '2026-11-30'],
    ['II kwartał 2027 r.', '2027-04-01'],
    ['III kw. 2027', '2027-07-01'],
    ['w IV kwartale 2027', '2027-10-01'],
  ])('reads %s as %s', (phrase, iso) => {
    expect(parseDate(phrase)?.iso).toBe(iso)
  })

  it('does not take a month abbreviation for a misspelt month', () => {
    expect(invalidDateWords('Faktura została wystawiona 30 lis 2026 r.')).toEqual([])
  })
})

describe('dates written with «of», a dot or «-go» after the day', () => {
  it.each([
    ['15th of April 2027', '2027-04-15'],
    ['the 15th day of April, 2027', '2027-04-15'],
    ['15. kwietnia 2027 r.', '2027-04-15'],
    ['15-go kwietnia 2027', '2027-04-15'],
  ])('reads "%s" to the day', (phrase, iso) => {
    expect(parseDate(phrase)).toEqual({ iso, precision: 'day' })
  })
})

describe('period words in a report are no misspelled month', () => {
  it.each([
    'Przychody za 9 miesięcy 2026 r. wzrosły o 12%.',
    'Po 3 kwartałach 2026 r. zysk wzrósł.',
    'Umowa została zawarta 12 III 2026 r.',
    'Zgodnie z uchwałą nr 12 z 2026 r.',
  ])('finds nothing wrong in "%s"', (sentence) => {
    expect(invalidDateWords(sentence)).toEqual([])
  })
})
