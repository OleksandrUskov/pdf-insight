import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ResultMeta } from '../../shared/analysis-schema'
import { briefExample } from '../../shared/fixtures/brief-example'
import type { AnalysisState } from '../hooks/useDocumentAnalysis'
import { DiagnosticsPanel } from './DiagnosticsPanel'

const meta: ResultMeta = {
  generatedAt: '2026-11-30T15:40:00.000Z',
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  attempts: 2,
  repairs: ['removed a Markdown code fence'],
  durationMs: 14_120,
  promptVersion: '2026-11-30.1',
  pagesWithoutText: [],
  injectionPages: [],
  dropped: [],
  unverifiedSentences: [],
}

const done: AnalysisState = {
  step: 'done',
  result: { ...briefExample, meta },
  document: null,
  savedAt: null,
  run: 1,
}

async function renderOpen(state: AnalysisState, { canRun = true, busy = false } = {}) {
  const onRun = vi.fn()
  const user = userEvent.setup()
  render(<DiagnosticsPanel state={state} canRun={canRun} busy={busy} onRun={onRun} />)
  await user.click(screen.getByText('Diagnostyka dla sprawdzających: symulacja błędów'))
  return { onRun, user }
}

describe('DiagnosticsPanel', () => {
  it('asks for a PDF first, and offers no fault before one is read', async () => {
    await renderOpen({ step: 'idle' }, { canRun: false })

    expect(screen.getByText(/Najpierw wgraj plik PDF/)).toBeInTheDocument()
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  })

  it('analyses the document again with the fault that was picked', async () => {
    const { onRun, user } = await renderOpen(done)

    await user.click(screen.getByRole('button', { name: 'Gemini niedostępne' }))
    await user.click(screen.getByRole('button', { name: 'Główny model niedostępny' }))

    expect(onRun.mock.calls).toEqual([['gemini-down'], ['primary-down']])
  })

  it('offers every fault the Worker and the browser can simulate', async () => {
    await renderOpen(done)

    expect(screen.getAllByRole('button')).toHaveLength(8)
  })

  it('says in plain Polish why it is in the demo and what a run does', async () => {
    await renderOpen(done)

    expect(
      screen.getByText(
        'Ten panel celowo zostawiono w wersji demo: pozwala sprawdzić obsługę błędów bez odłączania internetu.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Ponownie analizuje wczytany dokument, symulując jeden błąd. Błędy po stronie serwera są nakładane na prawdziwą odpowiedź modelu.',
      ),
    ).toBeInTheDocument()
  })

  it('shows how the last run went: model, attempts, repairs and time', async () => {
    await renderOpen(done)

    expect(screen.getByText('Gemini (gemini-3.5-flash-lite)')).toBeInTheDocument()
    expect(screen.getByText('Liczba prób').nextElementSibling).toHaveTextContent('2')
    expect(screen.getByText('usunięto blok Markdown')).toBeInTheDocument()
    expect(screen.getByText('14,1 s')).toBeInTheDocument()
  })

  it('shows the code of a failed run', async () => {
    await renderOpen({
      step: 'error',
      problem: 'AI_INVALID_RESPONSE',
      message: 'Model AI zwrócił dane, które nie przeszły weryfikacji. Spróbuj ponownie.',
      document: null,
      canRetry: true,
    })

    expect(screen.getByText('AI_INVALID_RESPONSE')).toBeInTheDocument()
  })

  it('says nothing about a run for a result opened from the history', async () => {
    await renderOpen({ ...done, savedAt: '2026-11-30T15:40:00.000Z' })

    expect(screen.queryByText('Liczba prób')).not.toBeInTheDocument()
  })

  it('disables the faults while an analysis is running', async () => {
    await renderOpen(done, { busy: true })

    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  })

  const failedOver = { ...meta, fallbackReason: 'error' as const }

  it('names the fallback model and why it answered, when it did', async () => {
    await renderOpen({
      ...done,
      result: { ...briefExample, meta: { ...failedOver, provider: 'workers-ai' } },
    })

    expect(screen.getByText('Model zapasowy').nextElementSibling).toHaveTextContent(
      'bo Gemini było niedostępne',
    )
  })

  it('does not name the fallback model when the second Gemini model answered', async () => {
    await renderOpen({ ...done, result: { ...briefExample, meta: failedOver } })

    expect(screen.getByText('Liczba prób')).toBeInTheDocument()
    expect(screen.queryByText('Model zapasowy')).not.toBeInTheDocument()
  })
})
