import { Fragment, useEffect, useMemo, useRef } from 'react'
import { flushSync } from 'react-dom'
import { DiagnosticsPanel } from './components/DiagnosticsPanel'
import { HistoryList } from './components/HistoryList'
import { JsonPreview } from './components/JsonPreview'
import { PrivacyNotice } from './components/PrivacyNotice'
import { ResultView } from './components/ResultView'
import { UploadZone } from './components/UploadZone'
import { useDocumentAnalysis, type AnalysisState } from './hooks/useDocumentAnalysis'
import { useHistory } from './hooks/useHistory'
import { formatDateTime } from './lib/display'
import { textFingerprint } from './lib/history'

function statusText(state: AnalysisState): string {
  switch (state.step) {
    case 'reading':
      return state.pageCount === null
        ? `Otwieranie pliku ${state.fileName}…`
        : `Odczytywanie pliku ${state.fileName}: strona ${String(state.pagesRead)} z ${String(state.pageCount)}…`
    case 'recognizing':
      return `Odczytywanie skanów w pliku ${state.fileName} (OCR): gotowe ${String(state.done)} z ${String(state.total)}…`
    case 'analyzing': {
      const { progress, document } = state
      if (!progress) {
        return `Analiza AI dokumentu ${document.fileName}… Zwykle trwa od 5 do 20 sekund.`
      }
      const total = String(progress.total)
      return progress.merging
        ? `Łączenie wyników ${total} części dokumentu ${document.fileName}…`
        : `Analiza AI długiego dokumentu ${document.fileName} w ${total} częściach: gotowe ${String(progress.done)} z ${total}…`
    }
    case 'done':
      return state.savedAt === null
        ? `Gotowe: przeanalizowano dokument ${state.result.document.fileName}.`
        : `Wynik z historii: ${state.result.document.fileName}, zapisany ${formatDateTime(state.savedAt)}.`
    case 'idle':
    case 'error':
      return ''
  }
}

/**
 * Takes the reader to the result: its heading at the top of the screen, so that the summary under
 * it is on the first screen, and keyboard focus on the heading.
 */
function showResultHeading() {
  const heading = document.getElementById('result-title')
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'start' })
}

/** Whether keyboard focus is nowhere useful: on the page itself, or on a control just disabled. */
function focusLost(): boolean {
  const focused = document.activeElement
  if (!focused || focused === document.body) return true
  const control = focused instanceof HTMLButtonElement || focused instanceof HTMLInputElement
  return control && focused.disabled
}

function EmptyState() {
  return (
    <section className="card empty-state" aria-labelledby="empty-title">
      <h2 id="empty-title">Co otrzymasz</h2>
      <ul>
        <li>krótkie podsumowanie w języku dokumentu (3–5 zdań),</li>
        <li>kwoty, daty, firmy i osoby wyszukane w treści,</li>
        <li>plik JSON zgodny ze schematem, gotowy do pobrania.</li>
      </ul>
    </section>
  )
}

export function App() {
  const history = useHistory()
  const {
    state,
    canAnalyzeAgain,
    analyzeFile,
    analyzeAgain,
    reportTooManyFiles,
    showSaved,
    closeResult,
  } = useDocumentAnalysis({
    onResult: history.add,
  })
  // The history entry of the result on screen: the one it was opened from, or the one saved from the
  // text just analysed. The result goes with that entry, as the reader sees the two as one thing.
  const shownDocument = state.step === 'done' ? state.document : null
  const shownText = useMemo(
    () => (shownDocument ? textFingerprint(shownDocument.pages) : null),
    [shownDocument],
  )
  const shownEntry =
    state.step === 'done'
      ? (state.entryId ?? history.entries.find((entry) => entry.fingerprint === shownText)?.id)
      : undefined
  const busy =
    state.step === 'reading' || state.step === 'recognizing' || state.step === 'analyzing'
  const statusRef = useRef<HTMLDivElement>(null)
  const alertRef = useRef<HTMLDivElement>(null)
  const freshResult = state.step === 'done' && state.savedAt === null

  // The control that started a run is disabled or gone while it runs, so keyboard and screen
  // reader users are taken to the status, then to the new result or to the error.
  useEffect(() => {
    if (busy && focusLost()) statusRef.current?.focus()
    if (freshResult) showResultHeading()
    if (state.step === 'error') alertRef.current?.focus()
  }, [busy, freshResult, state.step])

  return (
    <div className="page">
      <header className="page__header">
        <h1>PDF Insight</h1>
        <p className="page__lead">
          Wgraj plik PDF, a otrzymasz krótkie podsumowanie i dane w formacie JSON.
        </p>
      </header>

      <main className="page__main">
        <UploadZone
          disabled={busy}
          onFile={(file) => {
            void analyzeFile(file)
          }}
          onTooManyFiles={reportTooManyFiles}
        />
        <PrivacyNotice />

        <div
          ref={statusRef}
          role="status"
          tabIndex={-1}
          className={busy ? 'status status--busy' : 'status'}
        >
          {statusText(state)}
        </div>

        {state.step === 'error' && (
          <div ref={alertRef} role="alert" tabIndex={-1} className="alert alert--error">
            <p>{state.message}</p>
            {state.canRetry && state.document && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  analyzeAgain()
                }}
              >
                Spróbuj ponownie
              </button>
            )}
          </div>
        )}

        {state.step === 'idle' && <EmptyState />}

        {state.step === 'done' && (
          // A different result mounts afresh: no «Skopiowano» or open table carried over from the last.
          <Fragment key={state.run}>
            <ResultView result={state.result} smallText={state.document?.smallText ?? []} />
            <JsonPreview result={state.result} />
          </Fragment>
        )}

        <HistoryList
          entries={history.entries}
          disabled={busy}
          onOpen={(entry) => {
            // Render the result first, then move focus to its heading, so keyboard and screen
            // reader users land on what they opened instead of staying at the bottom of the page.
            flushSync(() => {
              showSaved(entry)
            })
            showResultHeading()
          }}
          onRemove={(id) => {
            history.remove(id)
            if (id === shownEntry) closeResult()
          }}
          onClear={() => {
            history.clear()
            if (shownEntry !== undefined) closeResult()
          }}
        />

        <DiagnosticsPanel
          state={state}
          canRun={canAnalyzeAgain}
          busy={busy}
          onRun={(fault) => {
            analyzeAgain(fault)
          }}
        />
      </main>
    </div>
  )
}
