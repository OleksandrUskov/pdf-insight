import { useState } from 'react'
import type { Analysis } from '../../shared/analysis-schema'
import { downloadJson } from '../lib/download'

/** The result as JSON: plain text in a <pre>, never HTML, so nothing in it can run. */
export function JsonPreview({ result }: { result: Analysis }) {
  const [copied, setCopied] = useState(false)
  const json = JSON.stringify(result, null, 2)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="card" aria-labelledby="json-title">
      <div className="card__header">
        <h2 id="json-title">Dane JSON</h2>
        <div className="actions">
          <button
            type="button"
            className="button button--primary"
            onClick={() => {
              downloadJson(result, result.document.fileName)
            }}
          >
            Pobierz plik .json
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              void copy()
            }}
          >
            {copied ? 'Skopiowano' : 'Kopiuj'}
          </button>
        </div>
      </div>
      {/* A box that scrolls must be reachable by keyboard in every browser, not only in Chromium. */}
      <pre className="json-preview" role="region" tabIndex={0} aria-label="Podgląd danych JSON">
        {json}
      </pre>
    </section>
  )
}
