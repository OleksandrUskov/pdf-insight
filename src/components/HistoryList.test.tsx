import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { briefExample } from '../../shared/fixtures/brief-example'
import type { HistoryEntry } from '../lib/history'
import { HistoryList } from './HistoryList'

const saved: HistoryEntry = { id: 'a', savedAt: '2026-11-30T15:40:00.000Z', analysis: briefExample }

function renderList(entries: HistoryEntry[], disabled = false) {
  const handlers = { onOpen: vi.fn(), onRemove: vi.fn(), onClear: vi.fn() }
  render(<HistoryList entries={entries} disabled={disabled} {...handlers} />)
  return handlers
}

describe('HistoryList', () => {
  it('shows nothing when no analysis has been saved', () => {
    renderList([])

    expect(screen.queryByRole('heading', { name: 'Historia analiz' })).not.toBeInTheDocument()
  })

  it('lists a saved analysis by its title, file, type and size', () => {
    renderList([saved])

    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('Umowa serwisowa')
    expect(item).toHaveTextContent('umowa.pdf · Umowa · 4 strony')
  })

  it('does not repeat the file name when it already stands in for a missing title', () => {
    const untitled: HistoryEntry = {
      ...saved,
      analysis: { ...briefExample, document: { ...briefExample.document, title: null } },
    }
    renderList([untitled])

    expect(screen.getByText('umowa.pdf')).toBeInTheDocument()
    expect(screen.getByText(/Umowa · 4 strony ·/)).not.toHaveTextContent('umowa.pdf')
  })

  it('says the history stays in this browser', () => {
    renderList([saved])

    expect(screen.getByText(/zapisane tylko w tej przeglądarce/)).toBeInTheDocument()
  })

  it('opens, removes and clears on request', async () => {
    const user = userEvent.setup()
    const { onOpen, onRemove, onClear } = renderList([saved])

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: umowa.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Usuń z historii: umowa.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Wyczyść historię' }))

    expect(onOpen).toHaveBeenCalledWith(saved)
    expect(onRemove).toHaveBeenCalledWith('a')
    expect(onClear).toHaveBeenCalledOnce()
  })

  it('disables every action while a file is being analysed', () => {
    renderList([saved], true)

    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  })
})
