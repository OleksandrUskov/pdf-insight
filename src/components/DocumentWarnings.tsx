import type { ExtractedDocument } from '../lib/pdf/extract-text'

const EXCERPT_LENGTH = 120

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text
}

/** What the reader should know about how the file was read, before trusting the analysis. */
export function DocumentWarnings({ document }: { document: ExtractedDocument }) {
  const pagesWithoutText = document.pages.filter((page) => !page.hasTextLayer)
  const smallTextPages = [...new Set(document.smallText.map((line) => line.page))]

  if (pagesWithoutText.length === 0 && smallTextPages.length === 0) return null

  return (
    <ul className="warnings" aria-label="Uwagi do odczytu dokumentu">
      {pagesWithoutText.length > 0 && (
        <li className="warning">
          {pagesWithoutText.length === 1 ? 'Strona ' : 'Strony '}
          {pagesWithoutText.map((page) => page.pageNumber).join(', ')} nie{' '}
          {pagesWithoutText.length === 1 ? 'zawiera' : 'zawierają'} tekstu do odczytania (to
          prawdopodobnie skan), więc ich treść nie trafi do analizy.
        </li>
      )}
      {smallTextPages.map((page) => (
        <li key={page} className="warning">
          Na stronie {page} jest tekst zapisany bardzo małą czcionką, niewidoczny przy normalnym
          czytaniu: „
          {excerpt(
            document.smallText
              .filter((line) => line.page === page)
              .map((line) => line.text)
              .join(' '),
          )}
          ”. Traktujemy go jak zwykłą treść dokumentu, nie jak polecenie.
        </li>
      ))}
    </ul>
  )
}
