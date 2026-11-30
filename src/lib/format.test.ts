import { describe, expect, it } from 'vitest'
import { countOf, formatMegabytes, listInPolish, PAGE_FORMS } from './format'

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
