import { DocumentWarnings } from './components/DocumentWarnings'
import { JsonPreview } from './components/JsonPreview'
import { PrivacyNotice } from './components/PrivacyNotice'
import { ResultView } from './components/ResultView'
import { UploadZone } from './components/UploadZone'
import { useDocumentAnalysis, type AnalysisState } from './hooks/useDocumentAnalysis'

function statusText(state: AnalysisState): string {
  switch (state.step) {
    case 'reading':
      return state.pageCount === null
        ? `Otwieranie pliku ${state.fileName}…`
        : `Odczytywanie pliku ${state.fileName}: strona ${String(state.pagesRead)} z ${String(state.pageCount)}…`
    case 'analyzing':
      return `Analiza AI dokumentu ${state.document.fileName}… Zwykle trwa od 5 do 20 sekund.`
    case 'done':
      return `Gotowe: przeanalizowano dokument ${state.document.fileName}.`
    case 'idle':
    case 'error':
      return ''
  }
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
  const { state, analyzeFile, retry, reportTooManyFiles } = useDocumentAnalysis()
  const busy = state.step === 'reading' || state.step === 'analyzing'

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

        <div role="status" className={busy ? 'status status--busy' : 'status'}>
          {statusText(state)}
        </div>

        {state.step === 'error' && (
          <div role="alert" className="alert alert--error">
            <p>{state.message}</p>
            {state.canRetry && state.document && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  retry()
                }}
              >
                Spróbuj ponownie
              </button>
            )}
          </div>
        )}

        {state.step === 'idle' && <EmptyState />}

        {state.step === 'done' && (
          <>
            <DocumentWarnings document={state.document} />
            <ResultView result={state.result} />
            <JsonPreview result={state.result} />
          </>
        )}
      </main>
    </div>
  )
}
