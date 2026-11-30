import { getDocument, GlobalWorkerOptions, PasswordException } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api'
import {
  findSmallText,
  hasTextLayer,
  linesFromRuns,
  pageText,
  removeRunningLines,
  type SmallTextLine,
} from './text-layout'

// The worker is bundled from the same installed package, so its version always matches the API
// (a mismatch makes pdf.js refuse to start), and Vite gives its URL the /pdf-insight/ base path.
GlobalWorkerOptions.workerSrc = workerUrl

export interface ExtractedPage {
  pageNumber: number
  text: string
  hasTextLayer: boolean
}

export interface ExtractedDocument {
  fileName: string
  pageCount: number
  pages: ExtractedPage[]
  /** Text set far smaller than the body: invisible to a reader, visible to the AI. */
  smallText: SmallTextLine[]
}

export type ExtractionProblem = 'password-protected' | 'unreadable'

export class ExtractionError extends Error {
  readonly problem: ExtractionProblem

  constructor(problem: ExtractionProblem, cause: unknown) {
    super(`PDF extraction failed: ${problem}`, { cause })
    this.name = 'ExtractionError'
    this.problem = problem
  }
}

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return 'str' in item
}

/** Reads the text layer of every page. The file never leaves the browser in this step. */
export async function extractText(
  file: File,
  onProgress?: (pagesRead: number, pageCount: number) => void,
): Promise<ExtractedDocument> {
  const loadingTask = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const pdf = await loadingTask.promise.catch((error: unknown) => {
      throw new ExtractionError(
        error instanceof PasswordException ? 'password-protected' : 'unreadable',
        error,
      )
    })

    const linesPerPage = []
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      const runs = content.items
        .filter(isTextItem)
        .map((item) => ({ text: item.str, height: item.height, endsLine: item.hasEOL }))
      linesPerPage.push(linesFromRuns(runs))
      page.cleanup()
      onProgress?.(pageNumber, pdf.numPages)
    }

    const cleanPages = removeRunningLines(linesPerPage)
    return {
      fileName: file.name,
      pageCount: pdf.numPages,
      pages: cleanPages.map((lines, index) => {
        const text = pageText(lines)
        return { pageNumber: index + 1, text, hasTextLayer: hasTextLayer(text) }
      }),
      smallText: findSmallText(cleanPages),
    }
  } finally {
    // pdf.js 6 releases the document and its worker through the loading task.
    await loadingTask.destroy()
  }
}
