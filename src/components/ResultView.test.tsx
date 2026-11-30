import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Analysis, ResultMeta } from '../../shared/analysis-schema'
import { briefExample } from '../../shared/fixtures/brief-example'
import { ResultView, VISIBLE_ROWS } from './ResultView'

const meta: ResultMeta = {
  generatedAt: '2026-11-30T15:40:00.000Z',
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  attempts: 1,
  repairs: [],
  durationMs: 12_000,
  promptVersion: 'test',
  pagesWithoutText: [],
  injectionPages: [],
  dropped: [],
  unverifiedSentences: [],
}

const amountsOf = (count: number): Analysis['amounts'] =>
  Array.from({ length: count }, (_, index) => ({
    value: 1000 + index,
    currency: 'PLN',
    context: `rata ${String(index + 1)}`,
    source: `${String(1000 + index)} zł`,
    page: 2,
  }))

const amountsTable = () =>
  within(screen.getByRole('heading', { name: 'Kwoty' }).closest('section') ?? document.body)

const bodyRows = () => amountsTable().getAllByRole('row').slice(1)

describe('ResultView', () => {
  it('shows under each amount and date the words it was read from, and their page', () => {
    render(
      <ResultView
        result={{
          ...briefExample,
          amounts: [
            {
              value: 12_500,
              currency: 'PLN',
              context: 'wynagrodzenie',
              source: '12 500,00 zł netto',
              page: 3,
            },
          ],
          dates: [{ date: '2026-10-01', context: 'termin płatności', source: '1 października' }],
          meta,
        }}
      />,
    )

    const amount = screen.getByText('„12 500,00 zł netto” · str. 3')
    expect(amount.textContent).toContain('str.\u00a03')
    expect(amount.closest('td')).toHaveTextContent(/^wynagrodzenie/)
    expect(screen.getByText('„1 października”').closest('td')).toHaveTextContent(
      /^termin płatności/,
    )
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Kwota',
      'Czego dotyczy',
      'Data',
      'Czego dotyczy',
    ])
  })

  it(`shows ${String(VISIBLE_ROWS)} rows of a longer table, and the rest on request`, async () => {
    const user = userEvent.setup()
    render(<ResultView result={{ ...briefExample, amounts: amountsOf(13), meta }} />)

    expect(bodyRows()).toHaveLength(VISIBLE_ROWS)
    const toggle = amountsTable().getByRole('button', { name: 'Pokaż wszystkie (13)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(toggle)

    expect(bodyRows()).toHaveLength(13)
    expect(amountsTable().getByRole('button', { name: 'Pokaż mniej' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it('offers nothing to expand in a table that fits', () => {
    render(<ResultView result={{ ...briefExample, amounts: amountsOf(VISIBLE_ROWS), meta }} />)

    expect(bodyRows()).toHaveLength(VISIBLE_ROWS)
    expect(amountsTable().queryByRole('button')).not.toBeInTheDocument()
  })

  it('names the page, or the pages, of a text aimed at AI', () => {
    const { rerender } = render(
      <ResultView result={{ ...briefExample, meta: { ...meta, injectionPages: [4] } }} />,
    )
    expect(screen.getByText(/^Na stronie 4 wykryto/)).toBeInTheDocument()

    rerender(<ResultView result={{ ...briefExample, meta: { ...meta, injectionPages: [4, 7] } }} />)
    expect(screen.getByText(/^Na stronach 4 i 7 wykryto/)).toBeInTheDocument()
  })

  it('counts the attempts the way Polish does', () => {
    const { rerender } = render(<ResultView result={{ ...briefExample, meta }} />)
    expect(screen.getByText(/1 próba,/)).toBeInTheDocument()

    rerender(<ResultView result={{ ...briefExample, meta: { ...meta, attempts: 2 } }} />)
    expect(screen.getByText(/2 próby,/)).toBeInTheDocument()

    rerender(<ResultView result={{ ...briefExample, meta: { ...meta, attempts: 5 } }} />)
    expect(screen.getByText(/5 prób,/)).toBeInTheDocument()
  })
})
