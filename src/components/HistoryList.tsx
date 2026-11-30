import { documentTypeLabel, formatDateTime } from '../lib/display'
import { countOf, PAGE_FORMS } from '../lib/format'
import type { HistoryEntry } from '../lib/history'

interface Props {
  entries: readonly HistoryEntry[]
  /** True while a file is being read or analysed. */
  disabled: boolean
  onOpen: (entry: HistoryEntry) => void
  onRemove: (id: string) => void
  onClear: () => void
}

/** Recent results saved in this browser (F-09): open one again, remove one, or clear them all. */
export function HistoryList({ entries, disabled, onOpen, onRemove, onClear }: Props) {
  if (entries.length === 0) return null

  return (
    <section className="card" aria-labelledby="history-title">
      <div className="card__header">
        <h2 id="history-title">Historia analiz</h2>
        <button type="button" className="button" disabled={disabled} onClick={onClear}>
          Wyczyść historię
        </button>
      </div>
      <p className="card__note">
        Ostatnie wyniki są zapisane tylko w tej przeglądarce i nie trafiają na żaden serwer.
      </p>
      <ul className="history">
        {entries.map((entry) => {
          const { document } = entry.analysis
          // The file name is the title when the document has none; it is not repeated below it.
          const details = [
            document.title === null ? null : document.fileName,
            documentTypeLabel(document.type),
            countOf(document.pages, PAGE_FORMS),
            formatDateTime(entry.savedAt),
          ].filter((detail) => detail !== null)
          return (
            <li key={entry.id} className="history__item">
              <div className="history__text">
                <span className="history__title">{document.title ?? document.fileName}</span>
                <span className="history__details">{details.join(' · ')}</span>
              </div>
              <div className="actions">
                <button
                  type="button"
                  className="button"
                  disabled={disabled}
                  aria-label={`Pokaż wynik: ${document.fileName}`}
                  onClick={() => {
                    onOpen(entry)
                  }}
                >
                  Pokaż
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={disabled}
                  aria-label={`Usuń z historii: ${document.fileName}`}
                  onClick={() => {
                    onRemove(entry.id)
                  }}
                >
                  Usuń
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
