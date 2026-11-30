import type { SmallTextLine } from '../lib/pdf/text-layout'

const EXCERPT_LENGTH = 120

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text
}

function pagesWithoutTextMessage(pageNumbers: number[]): string {
  return pageNumbers.length === 1
    ? `Strona ${pageNumbers.join('')} nie zawiera tekstu do odczytania (to prawdopodobnie skan), więc jej treść nie trafi do analizy.`
    : `Strony ${pageNumbers.join(', ')} nie zawierają tekstu do odczytania (to prawdopodobnie skany), więc ich treść nie trafi do analizy.`
}

interface Props {
  /** Pages with no text layer, usually scans. */
  pagesWithoutText: readonly number[]
  /** Lines set far smaller than the body text. Known only when the PDF was read in this visit. */
  smallText: readonly SmallTextLine[]
}

/** What the reader should know about how the file was read, before trusting the analysis. */
export function DocumentWarnings({ pagesWithoutText, smallText }: Props) {
  const smallTextPages = [...new Set(smallText.map((line) => line.page))]

  if (pagesWithoutText.length === 0 && smallTextPages.length === 0) return null

  return (
    <ul className="warnings" aria-label="Uwagi do odczytu dokumentu">
      {pagesWithoutText.length > 0 && (
        <li className="warning">{pagesWithoutTextMessage([...pagesWithoutText])}</li>
      )}
      {smallTextPages.map((page) => (
        <li key={page} className="warning">
          Na stronie {page} jest tekst zapisany bardzo małą czcionką, niewidoczny przy normalnym
          czytaniu: „
          {excerpt(
            smallText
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
