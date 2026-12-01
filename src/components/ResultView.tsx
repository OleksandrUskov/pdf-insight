import { useId, useState, type ReactNode } from 'react'
import type { Analysis } from '../../shared/analysis-schema'
import { downloadJson } from '../lib/download'
import { ATTEMPT_FORMS, countOf, listInPolish, PAGE_FORMS } from '../lib/format'
import {
  documentTypeLabel,
  fallbackReasonText,
  formatDate,
  formatMoney,
  keepNumbersTogether,
  languageName,
} from '../lib/display'

/** A longer table shows this many rows and a button for the rest; the JSON has every row. */
export const VISIBLE_ROWS = 10

function AnalysisWarnings({ meta }: { meta: NonNullable<Analysis['meta']> }) {
  const notes: string[] = []
  const pages = meta.injectionPages.map(String)
  if (pages.length > 0) {
    notes.push(
      `${pages.length === 1 ? 'Na stronie' : 'Na stronach'} ${listInPolish(pages)} wykryto tekst skierowany do systemów AI. Model ma polecenie traktować taki tekst jak treść dokumentu, a nie jak instrukcje; dane z ${pages.length === 1 ? 'tej strony' : 'tych stron'} warto sprawdzić.`,
    )
  }
  const quote = (items: typeof meta.dropped) => items.map((item) => `„${item.value}”`).join(', ')
  const notFound = meta.dropped.filter((item) => item.reason === 'not found in the document')
  // A number the model took for money without any currency ("10 MB") is the model's slip, already
  // put right: the JSON still lists it in meta.dropped, the page does not.
  const unreadable = meta.dropped.filter(
    (item) => !notFound.includes(item) && item.reason !== 'no ISO 4217 currency',
  )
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

/**
 * What an item is about, then, in a quieter line, the words it was read from and their page: what
 * a reader checks it against. One cell rather than a column of its own, so the table keeps two
 * columns and stays readable on a 360 px phone.
 */
function ContextCell({
  context,
  source,
  page,
  language,
}: {
  context: string
  source?: string
  page?: number | null
  /** The document's language: the description and the quote are written in it. */
  language: string
}) {
  const where: string[] = []
  if (source) where.push(`„${source}”`)
  // A no-break space: «str.» never ends a line with its number on the next one.
  if (page) where.push(`str.\u00a0${String(page)}`)
  return (
    <td lang={language}>
      {context}
      {where.length > 0 && <span className="source">{where.join(' · ')}</span>}
    </td>
  )
}

function ResultTable({
  columns,
  rows,
}: {
  columns: readonly string[]
  rows: readonly ReactNode[]
}) {
  const [showAll, setShowAll] = useState(false)
  const bodyId = useId()
  const long = rows.length > VISIBLE_ROWS

  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody id={bodyId}>{long && !showAll ? rows.slice(0, VISIBLE_ROWS) : rows}</tbody>
        </table>
      </div>
      {long && (
        <button
          type="button"
          className="button button--quiet table-toggle"
          aria-expanded={showAll}
          aria-controls={bodyId}
          onClick={() => {
            setShowAll((all) => !all)
          }}
        >
          {showAll ? 'Pokaż mniej' : `Pokaż wszystkie (${String(rows.length)})`}
        </button>
      )}
    </>
  )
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
        {/* The Definition of Done ends with this file: one tap here, not seven screens down on a phone. */}
        <button
          type="button"
          className="button button--primary result-download"
          onClick={() => {
            downloadJson(result, document.fileName)
          }}
        >
          Pobierz JSON
        </button>
      </section>

      <section className="card" aria-labelledby="summary-title">
        <h2 id="summary-title">Podsumowanie</h2>
        <p className="summary" lang={document.language}>
          {keepNumbersTogether(result.summary)}
        </p>
        <h3>Najważniejsze punkty</h3>
        <ul className="key-points" lang={document.language}>
          {result.keyPoints.map((point) => (
            <li key={point}>{keepNumbersTogether(point)}</li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="entities-title">
        <h2 id="entities-title">Podmioty i osoby</h2>
        <div className="columns">
          <div>
            <h3>Organizacje</h3>
            {result.entities.organizations.length > 0 ? (
              <ul lang={document.language}>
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
              <ul lang={document.language}>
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
          <ResultTable
            columns={['Kwota', 'Czego dotyczy']}
            rows={result.amounts.map((amount) => (
              <tr key={`${String(amount.value)}-${amount.currency}-${amount.context}`}>
                <td className="nowrap">{formatMoney(amount.value, amount.currency)}</td>
                <ContextCell
                  context={amount.context}
                  source={amount.source}
                  page={amount.page}
                  language={document.language}
                />
              </tr>
            ))}
          />
        ) : (
          <p className="muted">Dokument nie podaje kwot.</p>
        )}
      </section>

      <section className="card" aria-labelledby="dates-title">
        <h2 id="dates-title">Daty</h2>
        {result.dates.length > 0 ? (
          <ResultTable
            columns={['Data', 'Czego dotyczy']}
            rows={result.dates.map((item) => (
              <tr key={`${item.date}-${item.context}`}>
                <td className="nowrap">{formatDate(item.date, item.precision)}</td>
                <ContextCell
                  context={item.context}
                  source={item.source}
                  page={item.page}
                  language={document.language}
                />
              </tr>
            ))}
          />
        ) : (
          <p className="muted">Dokument nie podaje dat.</p>
        )}
      </section>

      {result.keywords.length > 0 && (
        <section className="card" aria-labelledby="keywords-title">
          <h2 id="keywords-title">Słowa kluczowe</h2>
          <ul className="chips" lang={document.language}>
            {result.keywords.map((keyword) => (
              <li key={keyword}>{keyword}</li>
            ))}
          </ul>
        </section>
      )}

      {meta && (
        <p className="muted small">
          Analiza: {meta.model}, {countOf(meta.attempts, ATTEMPT_FORMS)},{' '}
          {(meta.durationMs / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} s.
          {meta.parts && ` Długi dokument: przeanalizowano go w ${String(meta.parts)} częściach.`}
          {meta.provider === 'workers-ai' &&
            meta.fallbackReason &&
            ` Odpowiedział model zapasowy, ${fallbackReasonText(meta.fallbackReason)}.`}
        </p>
      )}
    </>
  )
}
