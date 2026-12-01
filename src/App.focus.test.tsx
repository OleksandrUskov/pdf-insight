import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { briefExample } from '../shared/fixtures/brief-example'
import { App } from './App'
import { useDocumentAnalysis, type AnalysisState } from './hooks/useDocumentAnalysis'
import { HISTORY_KEY, textFingerprint } from './lib/history'
import type { ExtractedDocument } from './lib/pdf/extract-text'

// The hook is replaced, so each test sets the state the page shows, step by step.
vi.mock('./hooks/useDocumentAnalysis', () => ({ useDocumentAnalysis: vi.fn() }))

const read: ExtractedDocument = {
  fileName: 'umowa.pdf',
  pageCount: 1,
  pages: [{ pageNumber: 1, text: 'Umowa serwisowa', source: 'text' }],
  smallText: [],
}

function showState(state: AnalysisState) {
  const analyzeAgain = vi.fn()
  const closeResult = vi.fn()
  vi.mocked(useDocumentAnalysis).mockReturnValue({
    state,
    canAnalyzeAgain: state.step === 'done' || state.step === 'error',
    analyzeFile: vi.fn(),
    analyzeAgain,
    reportTooManyFiles: vi.fn(),
    showSaved: vi.fn(),
    closeResult,
  })
  return { analyzeAgain, closeResult }
}

beforeEach(() => {
  localStorage.clear()
})

describe('App, keyboard focus during an analysis', () => {
  it('waits on the status while the analysis runs, then lands on the new result', () => {
    showState({ step: 'idle' })
    const { rerender } = render(<App />)

    showState({ step: 'analyzing', document: read, progress: null })
    rerender(<App />)
    expect(screen.getByRole('status')).toHaveFocus()

    showState({ step: 'done', result: briefExample, document: read, savedAt: null, run: 2 })
    rerender(<App />)
    expect(screen.getByRole('heading', { level: 2, name: 'Umowa serwisowa' })).toHaveFocus()
  })

  it('brings the new result to the top of the screen, so its summary is on the first screen', () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    showState({ step: 'idle' })
    const { rerender } = render(<App />)

    showState({ step: 'done', result: briefExample, document: read, savedAt: null, run: 2 })
    rerender(<App />)

    const heading = screen.getByRole('heading', { level: 2, name: 'Umowa serwisowa' })
    expect(scrolled).toHaveBeenCalledWith({ block: 'start' })
    expect(scrolled.mock.contexts).toContain(heading)
    expect(heading).toHaveFocus()
    scrolled.mockRestore()
  })

  it('lands on the error, where the retry button is, and the button analyses again', async () => {
    showState({ step: 'analyzing', document: read, progress: null })
    const { rerender } = render(<App />)

    const { analyzeAgain } = showState({
      step: 'error',
      problem: 'AI_UNAVAILABLE',
      message: 'Usługa sztucznej inteligencji jest chwilowo niedostępna. Spróbuj ponownie.',
      document: read,
      canRetry: true,
    })
    rerender(<App />)

    expect(screen.getByRole('alert')).toHaveFocus()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Spróbuj ponownie' }))
    expect(analyzeAgain).toHaveBeenCalledOnce()
  })
})

describe('App, the states the brief asks for', () => {
  it('shows an empty page that says what the user will get, and that the text goes to an AI API', () => {
    showState({ step: 'idle' })
    render(<App />)

    expect(screen.getByRole('heading', { level: 2, name: 'Co otrzymasz' })).toBeInTheDocument()
    expect(
      screen.getByText(/trafiają one do API sztucznej inteligencji Google Gemini/),
    ).toBeInTheDocument()
  })

  it('says what is happening while the AI analyses the document', () => {
    showState({ step: 'analyzing', document: read, progress: null })
    render(<App />)

    expect(screen.getByRole('status')).toHaveTextContent('Analiza AI dokumentu umowa.pdf')
  })
})

describe('App, the notes on a result', () => {
  it('shows the tiny text of the document just read inside the result card', () => {
    showState({
      step: 'done',
      result: briefExample,
      document: { ...read, smallText: [{ page: 4, text: 'INSTRUKCJA DLA SYSTEMU AI' }] },
      savedAt: null,
      run: 2,
    })
    render(<App />)

    const notes = screen.getByRole('list', { name: 'Uwagi' })
    expect(notes).toHaveTextContent('Na stronie 4 jest tekst zapisany bardzo małą czcionką')
    expect(notes.closest('section')).toHaveAccessibleName('Umowa serwisowa')
  })
})

describe('App, a result just produced and its history entry', () => {
  /** Saves entries in this order; `text` is the text an entry was analysed from. */
  function saveEntries(...entries: { id: string; fileName: string; text: string }[]) {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify({
        version: 1,
        entries: entries.map(({ id, fileName, text }) => ({
          id,
          savedAt: '2026-11-30T15:40:00.000Z',
          fingerprint: textFingerprint([{ text }]),
          analysis: { ...briefExample, document: { ...briefExample.document, fileName } },
        })),
      }),
    )
  }

  const justProduced: AnalysisState = {
    step: 'done',
    result: briefExample,
    document: read,
    savedAt: null,
    run: 2,
  }

  it('closes the new result when its own entry is removed, and not when another one is', async () => {
    saveEntries(
      { id: 'other', fileName: 'faktura.pdf', text: 'Faktura VAT' },
      { id: 'own', fileName: 'umowa.pdf', text: 'Umowa serwisowa' },
    )
    const { closeResult } = showState(justProduced)
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Usuń z historii: faktura.pdf' }))
    expect(closeResult).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Usuń z historii: umowa.pdf' }))
    expect(closeResult).toHaveBeenCalledOnce()
  })

  it('closes the new result when the history that holds it is cleared', async () => {
    saveEntries({ id: 'own', fileName: 'umowa.pdf', text: 'Umowa serwisowa' })
    const { closeResult } = showState(justProduced)
    render(<App />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Wyczyść historię' }))

    expect(closeResult).toHaveBeenCalledOnce()
  })

  it('keeps a new result the history does not hold when the history is cleared', async () => {
    saveEntries({ id: 'other', fileName: 'faktura.pdf', text: 'Faktura VAT' })
    const { closeResult } = showState(justProduced)
    render(<App />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Wyczyść historię' }))

    expect(closeResult).not.toHaveBeenCalled()
  })
})
