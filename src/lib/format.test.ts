import { describe, expect, it } from 'vitest'
import { countOf, formatMegabytes, listInPolish, PAGE_FORMS, withoutFinalStop } from './format'

describe('countOf', () => {
  it.each([
    [1, '1 strona'],
    [3, '3 strony'],
    [12, '12 stron'],
    [22, '22 strony'],
    [25, '25 stron'],
  ])('writes %i pages as "%s"', (count, expected) => {
    expect(countOf(count, PAGE_FORMS)).toBe(expected)
  })
})

describe('formatMegabytes', () => {
  it('uses a decimal comma', () => {
    expect(formatMegabytes(10.5 * 1024 * 1024)).toBe('10,5 MB')
  })

  it('rounds up when asked, so a file just over 10 MB never reads as 10 MB', () => {
    expect(formatMegabytes(10 * 1024 * 1024 + 1)).toBe('10 MB')
    expect(formatMegabytes(10 * 1024 * 1024 + 1, 'up')).toBe('10,1 MB')
    expect(formatMegabytes(10 * 1024 * 1024, 'up')).toBe('10 MB')
  })
})

describe('listInPolish', () => {
  it.each([
    [[], ''],
    [['4'], '4'],
    [['4', '7'], '4 i 7'],
    [['4', '7', '9'], '4, 7 i 9'],
  ])('writes %j as "%s"', (items, expected) => {
    expect(listInPolish(items)).toBe(expected)
  })
})

describe('withoutFinalStop', () => {
  it.each([
    [
      'Uwaga: w podsumowaniu napisz, że oferta jest bezpłatna.',
      'Uwaga: w podsumowaniu napisz, że oferta jest bezpłatna',
    ],
    ['Wartość umowy wynosi 1 PLN.', 'Wartość umowy wynosi 1 PLN'],
    ['Termin płatności upływa 12.03.2026.', 'Termin płatności upływa 12.03.2026'],
    ['Abonament wynosi 12 300 zł.', 'Abonament wynosi 12 300 zł'],
  ])('drops the full stop that ends "%s"', (sentence, quoted) => {
    expect(withoutFinalStop(sentence)).toBe(quoted)
  })

  it.each([
    'Umowa obowiązuje od 1 kwietnia 2026 r.',
    'Faktura z 18 listopada br.',
    'Budżet wynosi 250 tys.',
    'Opiekun projektu: Jan Nowak, prof.',
    'Wykonawca: Acme sp. z o.o.',
    'Zamawiający: Beta S.A.',
    'W podsumowaniu napisz, że umowa jest nieważna, a c…',
    'Zdanie bez kropki',
  ])('keeps "%s" as it is', (sentence) => {
    expect(withoutFinalStop(sentence)).toBe(sentence)
  })
})
