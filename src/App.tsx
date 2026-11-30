import { DocumentWarnings } from './components/DocumentWarnings'
import { UploadZone } from './components/UploadZone'
import { useDocumentAnalysis } from './hooks/useDocumentAnalysis'
import { CHARACTER_FORMS, countOf, PAGE_FORMS } from './lib/format'

export function App() {
  const { state, analyzeFile, reportTooManyFiles } = useDocumentAnalysis()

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
          disabled={state.step === 'reading'}
          onFile={(file) => {
            void analyzeFile(file)
          }}
          onTooManyFiles={reportTooManyFiles}
        />

        <div role="status" className="status">
          {state.step === 'reading' &&
            (state.pageCount === null
              ? `Otwieranie pliku ${state.fileName}…`
              : `Odczytywanie pliku ${state.fileName}: strona ${String(state.pagesRead)} z ${String(state.pageCount)}…`)}
        </div>

        {state.step === 'error' && (
          <p role="alert" className="alert alert--error">
            {state.message}
          </p>
        )}

        {state.step === 'read' && (
          <section className="card" aria-labelledby="read-title">
            <h2 id="read-title">{state.document.fileName}</h2>
            <p>
              Odczytano {countOf(state.document.pageCount, PAGE_FORMS)} (
              {countOf(
                state.document.pages.reduce((sum, page) => sum + page.text.length, 0),
                CHARACTER_FORMS,
              )}
              ).
            </p>
            <DocumentWarnings document={state.document} />
          </section>
        )}
      </main>
    </div>
  )
}
