import type { Analysis } from '../../shared/analysis-schema'
import { countOf, PAGE_FORMS } from '../lib/format'
import {
  documentTypeLabel,
  fallbackReasonText,
  formatDate,
  formatMoney,
  languageName,
} from '../lib/display'

function AnalysisWarnings({ meta }: { meta: NonNullable<Analysis['meta']> }) {
  const notes: string[] = []
  if (meta.injectionPages.length > 0) {
    notes.push(
      `Na stronie ${meta.injectionPages.join(', ')} wykryto tekst skierowany do systemów AI. Potraktowano go jak treść dokumentu, a zawartych w nim poleceń nie wykonano.`,
    )
  }
  const quote = (items: typeof meta.dropped) => items.map((item) => `„${item.value}”`).join(', ')
  const notFound = meta.dropped.filter((item) => item.reason === 'not found in the document')
  const unreadable = meta.dropped.filter((item) => item.reason !== 'not found in the document')
  if (notFound.length > 0) {
    notes.push(`Pominięto pozycje, których nie znaleziono w tekście dokumentu: ${quote(notFound)}.`)
  }
  if (unreadable.length > 0) {
    notes.push(`Pominięto pozycje, których nie udało się odczytać: ${quote(unreadable)}.`)
  }
  for (const sentence of meta.unverifiedSentences) {
    notes.push(`To zdanie podaje kwotę, której nie znaleziono w dokumencie: „${sentence}”.`)
  }
  if (notes.length === 0) return null
  return (
    <ul className="warnings" aria-label="Uwagi do analizy">
      {notes.map((note) => (
        <li key={note} className="warning">
          {note}
        </li>
      ))}
    </ul>
  )
}

function PageCell({ page }: { page: number | null | undefined }) {
  return <td>{page ? `str. ${String(page)}` : '—'}</td>
}

/** The analysis as a reader sees it. All values are rendered as text by React, never as HTML. */
export function ResultView({ result }: { result: Analysis }) {
  const { document, meta } = result

  return (
    <>
      <section className="card" aria-labelledby="result-title">
        <h2 id="result-title" tabIndex={-1}>
          {document.title ?? document.fileName}
        </h2>
        <dl className="facts">
          <div>
            <dt>Typ</dt>
            <dd>{documentTypeLabel(document.type)}</dd>
          </div>
          <div>
            <dt>Data</dt>
            <dd>{document.date ? formatDate(document.date) : 'brak'}</dd>
          </div>
          <div>
            <dt>Język</dt>
            <dd>{languageName(document.language)}</dd>
          </div>
          <div>
            <dt>Objętość</dt>
            <dd>{countOf(document.pages, PAGE_FORMS)}</dd>
          </div>
        </dl>
        {meta && <AnalysisWarnings meta={meta} />}
      </section>

      <section className="card" aria-labelledby="summary-title">
        <h2 id="summary-title">Podsumowanie</h2>
        <p className="summary">{result.summary}</p>
        <h3>Najważniejsze punkty</h3>
        <ul className="key-points">
          {result.keyPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="entities-title">
        <h2 id="entities-title">Podmioty i osoby</h2>
        <div className="columns">
          <div>
            <h3>Organizacje</h3>
            {result.entities.organizations.length > 0 ? (
              <ul>
                {result.entities.organizations.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">Brak w dokumencie.</p>
            )}
          </div>
          <div>
            <h3>Osoby</h3>
            {result.entities.people.length > 0 ? (
              <ul>
                {result.entities.people.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">Brak w dokumencie.</p>
            )}
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="amounts-title">
        <h2 id="amounts-title">Kwoty</h2>
        {result.amounts.length > 0 ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Kwota</th>
                  <th scope="col">Czego dotyczy</th>
                  <th scope="col">Źródło</th>
                </tr>
              </thead>
              <tbody>
                {result.amounts.map((amount) => (
                  <tr key={`${String(amount.value)}-${amount.currency}-${amount.context}`}>
                    <td className="nowrap">{formatMoney(amount.value, amount.currency)}</td>
                    <td>{amount.context}</td>
                    <PageCell page={amount.page} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Dokument nie podaje kwot.</p>
        )}
      </section>

      <section className="card" aria-labelledby="dates-title">
        <h2 id="dates-title">Daty</h2>
        {result.dates.length > 0 ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Czego dotyczy</th>
                  <th scope="col">Źródło</th>
                </tr>
              </thead>
              <tbody>
                {result.dates.map((item) => (
                  <tr key={`${item.date}-${item.context}`}>
                    <td className="nowrap">{formatDate(item.date, item.precision)}</td>
                    <td>{item.context}</td>
                    <PageCell page={item.page} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Dokument nie podaje dat.</p>
        )}
      </section>

      {result.keywords.length > 0 && (
        <section className="card" aria-labelledby="keywords-title">
          <h2 id="keywords-title">Słowa kluczowe</h2>
          <ul className="chips">
            {result.keywords.map((keyword) => (
              <li key={keyword}>{keyword}</li>
            ))}
          </ul>
        </section>
      )}

      {meta && (
        <p className="muted small">
          Analiza: {meta.model},{' '}
          {meta.attempts === 1 ? '1 próba' : `${String(meta.attempts)} próby`},{' '}
          {(meta.durationMs / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} s.
          {meta.parts && ` Długi dokument: przeanalizowano go w ${String(meta.parts)} częściach.`}
          {meta.fallbackReason &&
            ` Odpowiedział model zapasowy, ${fallbackReasonText(meta.fallbackReason)}.`}
        </p>
      )}
    </>
  )
}
