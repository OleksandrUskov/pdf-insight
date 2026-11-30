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
  height: number
}

/** Pages with less text than this are treated as having no text layer (typically a scan). */
export const MIN_TEXT_LAYER_CHARS = 20

/** A line is "small" when it is set below this share of the document's typical text height. */
export const SMALL_TEXT_RATIO = 0.6

/** Running headers and footers are looked for only this many lines from each page edge. */
const PAGE_EDGE_LINES = 2

/** A line counts as a running header or footer when it repeats on at least this share of pages. */
const RUNNING_LINE_SHARE = 0.6

function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Joins runs into lines in the order the PDF stores them. That order already follows columns in
 * well-formed PDFs, so positions are not re-sorted: re-sorting by height on the page is what mixes
 * the lines of two columns together.
 */
export function linesFromRuns(runs: readonly TextRun[]): TextLine[] {
  const lines: TextLine[] = []
  let text = ''
  let height = 0

  const finishLine = () => {
    const clean = collapseSpaces(text)
    if (clean) lines.push({ text: clean, height })
    text = ''
    height = 0
  }

  for (const run of runs) {
    text += run.text
    if (run.text.trim()) height = Math.max(height, run.height)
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

/**
 * Drops running headers and footers: lines near the top or bottom of a page that repeat on most
 * pages. They carry no information and cost tokens on every page.
 */
export function removeRunningLines(pages: readonly (readonly TextLine[])[]): TextLine[][] {
  if (pages.length < 3) return pages.map((page) => [...page])

  const pagesWithKey = new Map<string, number>()
  for (const page of pages) {
    for (const key of new Set(edgeLines(page).map(runningLineKey))) {
      pagesWithKey.set(key, (pagesWithKey.get(key) ?? 0) + 1)
    }
  }

  const minPages = Math.ceil(pages.length * RUNNING_LINE_SHARE)
  const isRunning = (line: TextLine) => (pagesWithKey.get(runningLineKey(line)) ?? 0) >= minPages

  return pages.map((page) => {
    const edges = new Set(edgeLines(page))
    return page.filter((line) => !(edges.has(line) && isRunning(line)))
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
 * Lines set far smaller than the document's body text. Readers do not see them, but the text
 * layer, and so the AI, does: it is a known way to hide instructions in a PDF.
 */
export function findSmallText(pages: readonly (readonly TextLine[])[]): SmallTextLine[] {
  const bodyHeight = median(pages.flat().map((line) => line.height))
  if (bodyHeight === 0) return []

  return pages.flatMap((page, index) =>
    page
      .filter((line) => line.height > 0 && line.height < bodyHeight * SMALL_TEXT_RATIO)
      .map((line) => ({ page: index + 1, text: line.text })),
  )
}
