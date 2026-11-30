import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { briefExample } from '../shared/fixtures/brief-example'
import { App } from './App'
import { useDocumentAnalysis, type AnalysisState } from './hooks/useDocumentAnalysis'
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
  vi.mocked(useDocumentAnalysis).mockReturnValue({
    state,
    canAnalyzeAgain: state.step === 'done' || state.step === 'error',
    analyzeFile: vi.fn(),
    analyzeAgain: vi.fn(),
    reportTooManyFiles: vi.fn(),
    showSaved: vi.fn(),
  })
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

  it('lands on the error, where the retry button is', () => {
    showState({ step: 'analyzing', document: read, progress: null })
    const { rerender } = render(<App />)

    showState({
      step: 'error',
      problem: 'AI_UNAVAILABLE',
      message: 'Usługa sztucznej inteligencji jest chwilowo niedostępna. Spróbuj ponownie.',
      document: read,
      canRetry: true,
    })
    rerender(<App />)

    expect(screen.getByRole('alert')).toHaveFocus()
  })
})
