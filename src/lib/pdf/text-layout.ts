import { MAX_OCR_PAGES } from '../../../shared/api'
import { collapseSpaces } from '../../../shared/text'

/**
 * Pure functions that turn the text runs pdf.js reports into clean page text. They know nothing
 * about pdf.js itself, so they are tested with plain arrays.
 */

/** One piece of text as pdf.js reports it, reduced to what the layout logic needs. */
export interface TextRun {
  text: string
  /** Height of the glyphs in PDF units, roughly the font size. */
  height: number
  /** pdf.js marks the run after which the PDF itself breaks the line. */
  endsLine: boolean
}

export interface TextLine {
  text: string
  /** The tallest run's height: the size a reader sees the line at. */
  height: number
  /** The runs the line was joined from, so text far smaller than the rest of it can be found. */
  runs: readonly TextRun[]
}

/** Pages with less text than this are treated as having no text layer (typically a scan). */
export const MIN_TEXT_LAYER_CHARS = 20

/** Text is "small" when it is set below this share of the document's typical text height. */
export const SMALL_TEXT_RATIO = 0.6

/**
 * Small text inside a line of body text counts from this many words: a hidden instruction needs
 * words, while a footnote mark or the 2 of m² is one.
 */
const MIN_HIDDEN_WORDS = 3

/** Running headers and footers are looked for only this many lines from each page edge. */
const PAGE_EDGE_LINES = 2

/** A line counts as a running header or footer when it repeats on at least this share of pages. */
const RUNNING_LINE_SHARE = 0.6

/**
 * Joins runs into lines in the order the PDF stores them. That order already follows columns in
 * well-formed PDFs, so positions are not re-sorted: re-sorting by height on the page is what mixes
 * the lines of two columns together.
 */
export function linesFromRuns(runs: readonly TextRun[]): TextLine[] {
  const lines: TextLine[] = []
  let lineRuns: TextRun[] = []

  const finishLine = () => {
    const text = collapseSpaces(lineRuns.map((run) => run.text).join(''))
    const height = Math.max(
      0,
      ...lineRuns.filter((run) => run.text.trim()).map((run) => run.height),
    )
    if (text) lines.push({ text, height, runs: lineRuns })
    lineRuns = []
  }

  for (const run of runs) {
    lineRuns.push(run)
    if (run.endsLine) finishLine()
  }
  finishLine()
  return lines
}

/** The same line on every page, apart from its numbers ("Strona 4 z 12"), compares equal. */
function runningLineKey(line: TextLine): string {
  return line.text.replace(/\d+/g, '#')
}

function edgeLines(page: readonly TextLine[]): TextLine[] {
  return [...page.slice(0, PAGE_EDGE_LINES), ...page.slice(-PAGE_EDGE_LINES)]
}

/** One page's copy of a line that repeats at the page edges, by its numbers. */
interface EdgeCopy {
  pageNumber: number
  numbers: readonly string[]
}

/**
 * Do the copies of a repeated line differ in nothing but the page's own number? "Strona 4 z 12"
 * and "Strona 5 z 12" do: that is one running footer. "Budżet etapu 4 wynosi 6000,00 zł" and
 * "Budżet etapu 5 wynosi 7500,00 zł" do not: their other numbers change too, so each is content.
 */
function differsOnlyInPageNumber(copies: readonly EdgeCopy[]): boolean {
  const [first] = copies
  if (!first) return false
  const varying = first.numbers
    .map((_, position) => position)
    .filter((position) => copies.some((copy) => copy.numbers[position] !== first.numbers[position]))
  const [position] = varying
  if (position === undefined) return true
  return (
    varying.length === 1 &&
    copies.every((copy) => Number(copy.numbers[position]) === copy.pageNumber)
  )
}

/**
 * Drops running headers and footers: lines near the top or bottom of a page that repeat on most
 * pages, the same apart from the page's own number. They carry no information and cost tokens on
 * every page. A line whose other numbers change from page to page (each page's budget, each
 * invoice's number and dates) is content, and the model must see it.
 */
export function removeRunningLines(pages: readonly (readonly TextLine[])[]): TextLine[][] {
  if (pages.length < 3) return pages.map((page) => [...page])

  const copiesByKey = new Map<string, EdgeCopy[]>()
  pages.forEach((page, index) => {
    const firstOnPage = new Map<string, TextLine>()
    for (const line of edgeLines(page)) {
      const key = runningLineKey(line)
      if (!firstOnPage.has(key)) firstOnPage.set(key, line)
    }
    for (const [key, line] of firstOnPage) {
      const copies = copiesByKey.get(key) ?? []
      copies.push({ pageNumber: index + 1, numbers: line.text.match(/\d+/g) ?? [] })
      copiesByKey.set(key, copies)
    }
  })

  const minPages = Math.ceil(pages.length * RUNNING_LINE_SHARE)
  const runningKeys = new Set(
    [...copiesByKey]
      .filter(([, copies]) => copies.length >= minPages && differsOnlyInPageNumber(copies))
      .map(([key]) => key),
  )

  return pages.map((page) => {
    const edges = new Set(edgeLines(page))
    return page.filter((line) => !(edges.has(line) && runningKeys.has(runningLineKey(line))))
  })
}

export function pageText(lines: readonly TextLine[]): string {
  return lines.map((line) => line.text).join('\n')
}

export function hasTextLayer(text: string): boolean {
  return text.replace(/\s/g, '').length >= MIN_TEXT_LAYER_CHARS
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

export interface SmallTextLine {
  page: number
  text: string
}

/**
 * Text set far smaller than the document's body text: a whole line, or words written into a line
 * of body text. Readers do not see it, but the text layer, and so the AI, does: it is a known way
 * to hide instructions in a PDF.
 */
export function findSmallText(pages: readonly (readonly TextLine[])[]): SmallTextLine[] {
  const bodyHeight = median(pages.flat().map((line) => line.height))
  if (bodyHeight === 0) return []
  const isSmall = (height: number) => height > 0 && height < bodyHeight * SMALL_TEXT_RATIO

  return pages.flatMap((page, index) =>
    page.flatMap((line) =>
      (isSmall(line.height) ? [line.text] : smallTextInside(line, isSmall)).map((text) => ({
        page: index + 1,
        text,
      })),
    ),
  )
}

/**
 * The stretches of small runs inside a line whose tallest run is body text: the line looks
 * ordinary, and what is written small in it cannot be read. Size is judged against the body of
 * the document, not the line, so ordinary text beside a large heading is not taken for hidden.
 */
function smallTextInside(line: TextLine, isSmall: (height: number) => boolean): string[] {
  const found: string[] = []
  let stretch = ''

  const finishStretch = () => {
    const text = collapseSpaces(stretch)
    if (text.split(' ').length >= MIN_HIDDEN_WORDS) found.push(text)
    stretch = ''
  }

  for (const run of line.runs) {
    // A space between two small runs belongs to the stretch; it does not end it.
    if (!run.text.trim() || isSmall(run.height)) stretch += run.text
    else finishStretch()
  }
  finishStretch()
  return found
}

/** A piece of text as pdf.js reports it (its `TextItem`), reduced to what the layout reads. */
export interface PdfTextItem {
  str: string
  height: number
  /** pdf.js sets it on the item after which the PDF itself breaks the line. */
  hasEOL: boolean
}

export interface LaidOutPage {
  pageNumber: number
  text: string
  /** 'none' for a page without a text layer, typically a scan, which OCR may read later. */
  source: 'text' | 'none'
}

/**
 * Everything the app does with the text pdf.js reports, page by page, apart from pdf.js itself:
 * lines joined where the PDF breaks them, running headers and footers removed, each page marked
 * as text or as having no text layer, and small text found.
 */
export function layOutPages(itemsPerPage: readonly (readonly PdfTextItem[])[]): {
  pages: LaidOutPage[]
  smallText: SmallTextLine[]
} {
  const lines = removeRunningLines(
    itemsPerPage.map((items) =>
      linesFromRuns(
        items.map((item) => ({ text: item.str, height: item.height, endsLine: item.hasEOL })),
      ),
    ),
  )
  return {
    pages: lines.map((pageLines, index) => {
      const text = pageText(pageLines)
      return { pageNumber: index + 1, text, source: hasTextLayer(text) ? 'text' : 'none' }
    }),
    smallText: findSmallText(lines),
  }
}

/**
 * The pages to draw as images for OCR: those without a text layer, the first MAX_OCR_PAGES of
 * them, which is also what a visitor may send to OCR in a minute.
 */
export function pagesForOcr<Page extends { source: string }>(pages: readonly Page[]): Page[] {
  return pages.filter((page) => page.source === 'none').slice(0, MAX_OCR_PAGES)
}
