import { listInPolish } from '../lib/format'
import type { SmallTextLine } from '../lib/pdf/text-layout'

const EXCERPT_LENGTH = 120

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text
}

const pageList = (pageNumbers: readonly number[]) => listInPolish(pageNumbers.map(String))

function pagesWithoutTextMessage(pageNumbers: number[]): string {
  return pageNumbers.length === 1
    ? `Strona ${pageList(pageNumbers)} nie zawiera tekstu do odczytania (to prawdopodobnie skan), więc jej treść nie trafi do analizy.`
    : `Strony ${pageList(pageNumbers)} nie zawierają tekstu do odczytania (to prawdopodobnie skany), więc ich treść nie trafi do analizy.`
}

function ocrPagesMessage(pageNumbers: readonly number[]): string {
  return pageNumbers.length === 1
    ? `Strona ${pageList(pageNumbers)} to skan: jej tekst odczytano automatycznie (OCR), więc może zawierać błędy odczytu.`
    : `Strony ${pageList(pageNumbers)} to skany: ich tekst odczytano automatycznie (OCR), więc może zawierać błędy odczytu.`
}

interface Props {
  /** Pages with no text: scans that OCR could not read, or that were past its limit. */
  pagesWithoutText: readonly number[]
  /** Scans whose text was read by OCR. */
  ocrPages: readonly number[]
  /** Lines set far smaller than the body text. Known only when the PDF was read in this visit. */
  smallText: readonly SmallTextLine[]
}

/** What the reader should know about how the file was read, before trusting the analysis. */
export function DocumentWarnings({ pagesWithoutText, ocrPages, smallText }: Props) {
  const smallTextPages = [...new Set(smallText.map((line) => line.page))]

  if (pagesWithoutText.length === 0 && ocrPages.length === 0 && smallTextPages.length === 0) {
    return null
  }

  return (
    <ul className="warnings" aria-label="Uwagi do odczytu dokumentu">
      {ocrPages.length > 0 && <li className="warning">{ocrPagesMessage(ocrPages)}</li>}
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
