import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ResultView', () => {
  it('offers the JSON download in the first card, before the long tables', async () => {
    let saved: Blob | undefined
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      saved = blob as Blob
      return 'blob:test'
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    render(<ResultView result={{ ...briefExample, meta }} />)

    const firstCard = screen
      .getByRole('heading', { level: 2, name: 'Umowa serwisowa' })
      .closest('section')
    await userEvent
      .setup()
      .click(within(firstCard ?? document.body).getByRole('button', { name: 'Pobierz JSON' }))

    expect(JSON.parse((await saved?.text()) ?? 'null')).toEqual({ ...briefExample, meta })
  })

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
    expect(screen.getByText(/^Na stronie 4 wykryto/)).toHaveTextContent(
      'dane z tej strony warto sprawdzić',
    )
    // The app cannot know what the model did with the text, so the note does not claim it.
    expect(screen.queryByText(/nie wykonano/)).not.toBeInTheDocument()

    rerender(<ResultView result={{ ...briefExample, meta: { ...meta, injectionPages: [4, 7] } }} />)
    expect(screen.getByText(/^Na stronach 4 i 7 wykryto/)).toHaveTextContent(
      'dane z tych stron warto sprawdzić',
    )
  })

  it('puts every note in one list inside the first card, under the title', () => {
    render(
      <ResultView
        result={{
          ...briefExample,
          meta: {
            ...meta,
            ocrPages: [11],
            injectionPages: [4],
            dropped: [{ field: 'amounts', value: '1 PLN', reason: 'not found in the document' }],
          },
        }}
        smallText={[{ page: 4, text: 'INSTRUKCJA DLA SYSTEMU AI' }]}
      />,
    )

    const notes = screen.getByRole('list', { name: 'Uwagi' })
    expect(screen.getAllByRole('list', { name: /^Uwagi/ })).toHaveLength(1)
    expect(notes.closest('section')).toHaveAccessibleName(briefExample.document.title ?? '')
    expect(within(notes).getAllByRole('listitem')).toHaveLength(3)
    expect(within(notes).getAllByText(/stronie 4/)).toHaveLength(1)
  })

  it('counts the attempts the way Polish does', () => {
    const { rerender } = render(<ResultView result={{ ...briefExample, meta }} />)
    expect(screen.getByText(/1 próba,/)).toBeInTheDocument()

    rerender(<ResultView result={{ ...briefExample, meta: { ...meta, attempts: 2 } }} />)
    expect(screen.getByText(/2 próby,/)).toBeInTheDocument()

    rerender(<ResultView result={{ ...briefExample, meta: { ...meta, attempts: 5 } }} />)
    expect(screen.getByText(/5 prób,/)).toBeInTheDocument()
  })

  it('marks what is written in the document’s language with that language', () => {
    const english = { ...briefExample, document: { ...briefExample.document, language: 'en' } }
    render(<ResultView result={{ ...english, summary: 'The agreement sets the terms.', meta }} />)

    expect(screen.getByText('The agreement sets the terms.')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('serwis').closest('[lang]')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('wynagrodzenie').closest('td')).toHaveAttribute('lang', 'en')
    expect(screen.getByRole('heading', { name: 'Podsumowanie' }).closest('[lang]')).toBeNull()
  })

  it('says the fallback model answered only when it did, and why', () => {
    const fallback = { ...meta, fallbackReason: 'timeout' as const }
    const { rerender } = render(
      <ResultView result={{ ...briefExample, meta: { ...fallback, provider: 'workers-ai' } }} />,
    )
    expect(
      screen.getByText(/Odpowiedział model zapasowy, bo Gemini nie odpowiedziało na czas\./),
    ).toBeInTheDocument()

    // The second Gemini model answered: no fallback model was asked.
    rerender(
      <ResultView
        result={{ ...briefExample, meta: { ...fallback, model: 'gemini-3.1-flash-lite' } }}
      />,
    )
    expect(screen.queryByText(/model zapasowy/)).not.toBeInTheDocument()
  })

  it('warns about a summary sentence with an amount the document does not have, and about dropped items', () => {
    render(
      <ResultView
        result={{
          ...briefExample,
          meta: {
            ...meta,
            unverifiedSentences: ['Wartość umowy wynosi 1 PLN.'],
            dropped: [
              { field: 'amounts', value: '99 000 zł', reason: 'not found in the document' },
              { field: 'amounts', value: '10 MB', reason: 'no ISO 4217 currency' },
              { field: 'dates', value: 'wkrótce', reason: 'not a date' },
            ],
          },
        }}
      />,
    )
    const warnings = screen.getByRole('list', { name: 'Uwagi' })

    expect(warnings).toHaveTextContent(
      'To zdanie podaje kwotę, której nie znaleziono w dokumencie: „Wartość umowy wynosi 1 PLN”.',
    )
    expect(warnings).toHaveTextContent('nie znaleziono w tekście dokumentu: „99 000 zł”')
    expect(warnings).toHaveTextContent('nie udało się odczytać: „wkrótce”')
    // The model's slip with no currency is put right silently; the JSON still lists it.
    expect(warnings).not.toHaveTextContent('10 MB')
  })

  it('keeps a number and its currency on one line in the summary and the key points', () => {
    render(
      <ResultView
        result={{
          ...briefExample,
          summary: 'Wynagrodzenie wynosi 184 500,00 zł netto.',
          keyPoints: ['Abonament 12 300,00 PLN miesięcznie'],
          meta,
        }}
      />,
    )

    expect(screen.getByText(/Wynagrodzenie wynosi/).textContent).toBe(
      'Wynagrodzenie wynosi 184\u00a0500,00\u00a0zł netto.',
    )
    expect(screen.getByText(/Abonament/).textContent).toBe(
      'Abonament 12\u00a0300,00\u00a0PLN miesięcznie',
    )
  })

  it('writes an amount in another currency with that currency', () => {
    render(
      <ResultView
        result={{
          ...briefExample,
          amounts: [{ value: 8600, currency: 'EUR', context: 'licencja', source: '8 600 EUR' }],
          meta,
        }}
      />,
    )

    expect(screen.getByText(/8\s600,00\s€/)).toBeInTheDocument()
  })
})
