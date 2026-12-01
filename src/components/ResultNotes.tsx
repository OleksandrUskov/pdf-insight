import type { Analysis } from '../../shared/analysis-schema'
import { listInPolish, withoutFinalStop } from '../lib/format'
import type { SmallTextLine } from '../lib/pdf/text-layout'

const EXCERPT_LENGTH = 120

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : withoutFinalStop(text)
}

const pageList = (pageNumbers: readonly number[]) => listInPolish(pageNumbers.map(String))

function ocrPagesNote(pageNumbers: readonly number[]): string {
  return pageNumbers.length === 1
    ? `Strona ${pageList(pageNumbers)} to skan: jej tekst odczytano automatycznie (OCR), więc może zawierać błędy odczytu.`
    : `Strony ${pageList(pageNumbers)} to skany: ich tekst odczytano automatycznie (OCR), więc może zawierać błędy odczytu.`
}

function pagesWithoutTextNote(pageNumbers: readonly number[]): string {
  return pageNumbers.length === 1
    ? `Strona ${pageList(pageNumbers)} nie zawiera tekstu do odczytania (to prawdopodobnie skan), więc jej treść nie trafi do analizy.`
    : `Strony ${pageList(pageNumbers)} nie zawierają tekstu do odczytania (to prawdopodobnie skany), więc ich treść nie trafi do analizy.`
}

function injectionNote(pageNumbers: readonly number[]): string {
  const one = pageNumbers.length === 1
  return `${one ? 'Na stronie' : 'Na stronach'} ${pageList(pageNumbers)} wykryto tekst skierowany do systemów AI. Model ma polecenie traktować taki tekst jak treść dokumentu, a nie jak instrukcje; dane z ${one ? 'tej strony' : 'tych stron'} warto sprawdzić.`
}

/**
 * Text set far smaller than the body, quoted, as the reader cannot see it on the page. On a page
 * where text aimed at AI was found as well, both are one line: they are usually the same text.
 */
function smallTextNote(page: number, text: string, aimedAtAi: boolean): string {
  const hidden = `tekst zapisany bardzo małą czcionką, niewidoczny przy normalnym czytaniu: „${excerpt(text)}”.`
  return aimedAtAi
    ? `${injectionNote([page])} Na tej stronie jest ${hidden}`
    : `Na stronie ${String(page)} jest ${hidden} Traktujemy go jak zwykłą treść dokumentu, nie jak polecenie.`
}

interface Props {
  meta: Analysis['meta']
  /** Lines set far smaller than the body text. Known only when the PDF was read in this visit. */
  smallText: readonly SmallTextLine[]
}

/**
 * What the reader should know before trusting the result, as one list in its first card: how the
 * file was read, what a page holds that the eye does not see, and what the analysis left out.
 */
export function ResultNotes({ meta, smallText }: Props) {
  const notes: string[] = []
  const ocrPages = meta?.ocrPages ?? []
  const pagesWithoutText = meta?.pagesWithoutText ?? []
  const injectionPages = meta?.injectionPages ?? []
  if (ocrPages.length > 0) notes.push(ocrPagesNote(ocrPages))
  if (pagesWithoutText.length > 0) notes.push(pagesWithoutTextNote(pagesWithoutText))

  const smallTextPages = [...new Set(smallText.map((line) => line.page))]
  const injectionOnly = injectionPages.filter((page) => !smallTextPages.includes(page))
  if (injectionOnly.length > 0) notes.push(injectionNote(injectionOnly))
  for (const page of smallTextPages) {
    const text = smallText
      .filter((line) => line.page === page)
      .map((line) => line.text)
      .join(' ')
    notes.push(smallTextNote(page, text, injectionPages.includes(page)))
  }

  if (meta) {
    const quote = (items: typeof meta.dropped) => items.map((item) => `„${item.value}”`).join(', ')
    const notFound = meta.dropped.filter((item) => item.reason === 'not found in the document')
    // A number the model took for money without any currency ("10 MB") is the model's slip, already
    // put right: the JSON still lists it in meta.dropped, the page does not.
    const unreadable = meta.dropped.filter(
      (item) => !notFound.includes(item) && item.reason !== 'no ISO 4217 currency',
    )
    if (notFound.length > 0) {
      notes.push(
        `Pominięto pozycje, których nie znaleziono w tekście dokumentu: ${quote(notFound)}.`,
      )
    }
    if (unreadable.length > 0) {
      notes.push(`Pominięto pozycje, których nie udało się odczytać: ${quote(unreadable)}.`)
    }
    for (const sentence of meta.unverifiedSentences) {
      notes.push(
        `To zdanie podaje kwotę, której nie znaleziono w dokumencie: „${withoutFinalStop(sentence)}”.`,
      )
    }
  }

  if (notes.length === 0) return null
  return (
    <ul className="warnings" aria-label="Uwagi">
      {notes.map((note) => (
        <li key={note} className="warning">
          {note}
        </li>
      ))}
    </ul>
  )
}
