import { describe, expect, it } from 'vitest'
import { countOf, formatMegabytes, PAGE_FORMS } from './format'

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
})
