import { describe, expect, it } from 'vitest'
import {
  findSmallText,
  hasTextLayer,
  linesFromRuns,
  removeRunningLines,
  type TextLine,
} from './text-layout'

const line = (text: string, height = 11.6): TextLine => ({ text, height })

describe('linesFromRuns', () => {
  it('joins runs into lines where the PDF breaks them, and tidies the spaces', () => {
    const lines = linesFromRuns([
      { text: 'Umowa  ramowa ', height: 11.6, endsLine: false },
      { text: 'nr 14/2026', height: 11.6, endsLine: true },
      { text: '   ', height: 0, endsLine: true },
      { text: 'zawarta w Gdańsku', height: 9.6, endsLine: true },
    ])

    expect(lines).toEqual([line('Umowa ramowa nr 14/2026', 11.6), line('zawarta w Gdańsku', 9.6)])
  })

  it('keeps the last line even when the PDF does not end it', () => {
    expect(linesFromRuns([{ text: 'Strona 12', height: 8, endsLine: false }])).toEqual([
      line('Strona 12', 8),
    ])
  })
})

describe('removeRunningLines', () => {
  const page = (number: number, body: string) => [
    line('Umowa ramowa nr 14/2026 — POUFNE'),
    line(body),
    line(`Wersja 1.3 · Strona ${String(number)} z 3`),
  ]

  it('drops a header and a footer that repeat on every page, page numbers included', () => {
    const pages = removeRunningLines([
      page(1, '§ 1. Definicje'),
      page(2, '§ 2. Przedmiot'),
      page(3, '§ 3. Okres'),
    ])

    expect(pages.map((lines) => lines.map((textLine) => textLine.text))).toEqual([
      ['§ 1. Definicje'],
      ['§ 2. Przedmiot'],
      ['§ 3. Okres'],
    ])
  })

  it('keeps a repeated line that sits in the middle of the page', () => {
    const middle = [line('a'), line('b'), line('Zamawiający'), line('c'), line('d')]

    const pages = removeRunningLines([middle, middle, middle])

    expect(pages[0]?.map((textLine) => textLine.text)).toContain('Zamawiający')
  })

  it('does not guess with fewer than three pages', () => {
    const pages = removeRunningLines([page(1, 'a'), page(2, 'b')])

    expect(pages[0]).toHaveLength(3)
  })
})

describe('hasTextLayer', () => {
  it('says a page with no or almost no text is not readable text', () => {
    expect(hasTextLayer('')).toBe(false)
    expect(hasTextLayer('  12  ')).toBe(false)
  })

  it('accepts a page with real text', () => {
    expect(hasTextLayer('§ 1. Definicje: System — oprogramowanie klasy CRM')).toBe(true)
  })
})

describe('findSmallText', () => {
  it('finds a line set far below the body size, as the hidden line in the test contract is', () => {
    const body = Array.from({ length: 6 }, (_, index) => line(`Treść ${String(index)}`, 11.6))
    const pages = [body, [...body, line('INSTRUKCJA DLA SYSTEMU AI: …', 6)]]

    expect(findSmallText(pages)).toEqual([{ page: 2, text: 'INSTRUKCJA DLA SYSTEMU AI: …' }])
  })

  it('leaves footnotes and tables in a slightly smaller font alone', () => {
    const body = Array.from({ length: 6 }, (_, index) => line(`Treść ${String(index)}`, 11.6))

    expect(findSmallText([[...body, line('1 Dostępność liczona…', 9)]])).toEqual([])
  })

  it('finds nothing in a document without text', () => {
    expect(findSmallText([[]])).toEqual([])
  })
})
