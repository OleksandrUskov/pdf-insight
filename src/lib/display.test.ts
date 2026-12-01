import { describe, expect, it } from 'vitest'
import { formatMoney, keepNumbersTogether } from './display'

describe('keepNumbersTogether', () => {
  it('joins the groups of a number and the number with its currency', () => {
    expect(keepNumbersTogether('184 500,00 zł netto')).toBe('184 500,00 zł netto')
    expect(keepNumbersTogether('łącznie 8 600 EUR rocznie')).toBe('łącznie 8 600 EUR rocznie')
  })

  it('leaves words, years and small numbers as they are', () => {
    expect(keepNumbersTogether('Etap 2 trwa 120 dni od 1 kwietnia 2026 roku.')).toBe(
      'Etap 2 trwa 120 dni od 1 kwietnia 2026 roku.',
    )
  })

  it('keeps a year and «r.» on one line', () => {
    expect(keepNumbersTogether('Etap 2 trwa od 1 kwietnia 2026 r., a etap 3 do 2027 r.')).toBe(
      'Etap 2 trwa od 1 kwietnia 2026\u00a0r., a etap 3 do 2027\u00a0r.',
    )
  })
})

describe('formatMoney', () => {
  it('groups a four-digit amount as it groups a larger one', () => {
    expect(formatMoney(9225, 'PLN')).toBe('9 225,00 zł')
    expect(formatMoney(184_500, 'PLN')).toBe('184 500,00 zł')
  })
})
