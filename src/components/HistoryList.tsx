import { flushSync } from 'react-dom'
import { documentTypeLabel, formatDateTime } from '../lib/display'
import { countOf, PAGE_FORMS } from '../lib/format'
import type { HistoryEntry } from '../lib/history'
import { UPLOAD_INPUT_ID } from './UploadZone'

interface Props {
  entries: readonly HistoryEntry[]
  /** True while a file is being read or analysed. */
  disabled: boolean
  onOpen: (entry: HistoryEntry) => void
  onRemove: (id: string) => void
  onClear: () => void
}

const openButtonId = (entry: HistoryEntry) => `history-open-${entry.id}`

/**
 * A removed entry takes its focused button with it, so focus moves to what is next: a neighbouring
 * entry, or the file input when the list is gone.
 */
function focusAfterRemoval(neighbour: HistoryEntry | undefined) {
  const target = neighbour ? openButtonId(neighbour) : UPLOAD_INPUT_ID
  document.getElementById(target)?.focus()
}

/** Recent results saved in this browser (F-09): open one again, remove one, or clear them all. */
export function HistoryList({ entries, disabled, onOpen, onRemove, onClear }: Props) {
  if (entries.length === 0) return null

  return (
    <section className="card" aria-labelledby="history-title">
      <div className="card__header">
        <h2 id="history-title">Historia analiz</h2>
        <button
          type="button"
          className="button"
          disabled={disabled}
          onClick={() => {
            flushSync(onClear)
            focusAfterRemoval(undefined)
          }}
        >
          Wyczyść historię
        </button>
      </div>
      <p className="card__note">
        Ostatnie wyniki są zapisane tylko w tej przeglądarce i nie trafiają na żaden serwer.
      </p>
      <ul className="history">
        {entries.map((entry, index) => {
          const saved = entry.analysis.document
          // The file name is the title when the document has none; it is not repeated below it.
          const details = [
            saved.title === null ? null : saved.fileName,
            documentTypeLabel(saved.type),
            countOf(saved.pages, PAGE_FORMS),
            formatDateTime(entry.savedAt),
          ].filter((detail) => detail !== null)
          return (
            <li key={entry.id} className="history__item">
              <div className="history__text">
                <span className="history__title">{saved.title ?? saved.fileName}</span>
                <span className="history__details">{details.join(' · ')}</span>
              </div>
              <div className="actions">
                <button
                  id={openButtonId(entry)}
                  type="button"
                  className="button"
                  disabled={disabled}
                  aria-label={`Pokaż wynik: ${saved.fileName}`}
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
                  aria-label={`Usuń z historii: ${saved.fileName}`}
                  onClick={() => {
                    const neighbour = entries[index + 1] ?? entries[index - 1]
                    flushSync(() => {
                      onRemove(entry.id)
                    })
                    focusAfterRemoval(neighbour)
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
