import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { briefExample } from '../shared/fixtures/brief-example'
import { App } from './App'
import { HISTORY_KEY } from './lib/history'

function saveInHistory(...entries: { id: string; fileName: string }[]) {
  const stored = entries.map(({ id, fileName }) => ({
    id,
    savedAt: '2026-11-30T15:40:00.000Z',
    analysis: { ...briefExample, document: { ...briefExample.document, fileName } },
  }))
  localStorage.setItem(HISTORY_KEY, JSON.stringify({ version: 1, entries: stored }))
}

beforeEach(() => {
  localStorage.clear()
})

describe('App', () => {
  it('shows the product name as the main heading', () => {
    render(<App />)

    expect(screen.getByRole('heading', { level: 1, name: 'PDF Insight' })).toBeInTheDocument()
  })

  it('explains in Polish why a file that is not a PDF is refused', async () => {
    // A user can switch the file dialog to "all files", so the accept attribute is not a guard.
    const user = userEvent.setup({ applyAccept: false })
    render(<App />)

    await user.upload(
      screen.getByLabelText(/Przeciągnij plik PDF tutaj/),
      new File(['hello'], 'notatki.txt', { type: 'text/plain' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('To nie jest plik PDF')
  })

  it('explains that an image renamed to .pdf is not a PDF inside', async () => {
    const user = userEvent.setup()
    render(<App />)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    await user.upload(
      screen.getByLabelText(/Przeciągnij plik PDF tutaj/),
      new File([png], 'skan.pdf', { type: 'application/pdf' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('w środku nie jest dokumentem PDF')
  })

  it('opens a saved analysis from the history and moves focus to it', async () => {
    saveInHistory({ id: 'a', fileName: 'umowa.pdf' })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: umowa.pdf' }))

    expect(screen.getByRole('heading', { level: 2, name: 'Umowa serwisowa' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Wynik z historii: umowa.pdf, zapisany')
    expect(screen.getByRole('button', { name: 'Pobierz plik .json' })).toBeEnabled()
  })

  it('removes a saved analysis from the list and from the browser', async () => {
    saveInHistory({ id: 'a', fileName: 'umowa.pdf' }, { id: 'b', fileName: 'faktura.pdf' })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Usuń z historii: umowa.pdf' }))

    expect(screen.queryByRole('button', { name: 'Pokaż wynik: umowa.pdf' })).not.toBeInTheDocument()
    expect(localStorage.getItem(HISTORY_KEY)).not.toContain('umowa.pdf')
    expect(localStorage.getItem(HISTORY_KEY)).toContain('faktura.pdf')
  })

  it('keeps keyboard focus in the list after a removal, and on the file input after clearing it', async () => {
    saveInHistory({ id: 'a', fileName: 'umowa.pdf' }, { id: 'b', fileName: 'faktura.pdf' })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Usuń z historii: umowa.pdf' }))
    expect(screen.getByRole('button', { name: 'Pokaż wynik: faktura.pdf' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Wyczyść historię' }))
    expect(screen.getByLabelText(/Przeciągnij plik PDF tutaj/)).toHaveFocus()
  })

  it('closes a saved result when its entry is removed, or when the history is cleared', async () => {
    saveInHistory({ id: 'a', fileName: 'umowa.pdf' }, { id: 'b', fileName: 'faktura.pdf' })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: umowa.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Usuń z historii: umowa.pdf' }))
    expect(screen.queryByRole('heading', { name: 'Umowa serwisowa' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).not.toHaveTextContent('Wynik z historii')
    expect(screen.getByRole('heading', { name: 'Co otrzymasz' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: faktura.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Wyczyść historię' }))
    expect(screen.queryByRole('heading', { name: 'Umowa serwisowa' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Co otrzymasz' })).toBeInTheDocument()
  })

  it('keeps a saved result open when another entry is removed', async () => {
    saveInHistory({ id: 'a', fileName: 'umowa.pdf' }, { id: 'b', fileName: 'faktura.pdf' })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: umowa.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Usuń z historii: faktura.pdf' }))

    expect(screen.getByRole('status')).toHaveTextContent('Wynik z historii: umowa.pdf')
    expect(screen.getByRole('heading', { name: 'Umowa serwisowa' })).toBeInTheDocument()
  })

  it('does not carry «Skopiowano» over to another saved result', async () => {
    saveInHistory({ id: 'a', fileName: 'umowa.pdf' }, { id: 'b', fileName: 'faktura.pdf' })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: umowa.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Kopiuj' }))
    expect(screen.getByRole('button', { name: 'Skopiowano' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pokaż wynik: faktura.pdf' }))
    expect(screen.getByRole('button', { name: 'Kopiuj' })).toBeInTheDocument()
  })
})
