import { getDocument, GlobalWorkerOptions, PasswordException } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api'
import { MAX_OCR_PAGES, type PageSource } from '../../../shared/api'
import { ExtractionError } from './extraction-error'
import { renderPageImage, type PageImage } from './page-image'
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
  /** Where the text comes from: the PDF's text layer, OCR of the page's image, or nowhere. */
  source: PageSource
  /** For a page without a text layer: its image, waiting for OCR (F-10). */
  image?: PageImage
}

export interface ExtractedDocument {
  fileName: string
  pageCount: number
  pages: ExtractedPage[]
  /** Text set far smaller than the body: invisible to a reader, visible to the AI. */
  smallText: SmallTextLine[]
}

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return 'str' in item
}

/**
 * Reads the text layer of every page, and renders the pages that have none (scans) as images for
 * OCR, at most MAX_OCR_PAGES of them. The file never leaves the browser in this step.
 */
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
    const pages = cleanPages.map((lines, index): ExtractedPage => {
      const text = pageText(lines)
      return { pageNumber: index + 1, text, source: hasTextLayer(text) ? 'text' : 'none' }
    })

    // Scans are drawn now, while the document is open; OCR reads the images in the next step.
    const scans = pages.filter((page) => page.source === 'none').slice(0, MAX_OCR_PAGES)
    for (const scan of scans) {
      try {
        scan.image = await renderPageImage(await pdf.getPage(scan.pageNumber))
      } catch {
        // A page that cannot be drawn stays without text, and the user is told so.
      }
    }

    return {
      fileName: file.name,
      pageCount: pdf.numPages,
      pages,
      smallText: findSmallText(cleanPages),
    }
  } finally {
    // pdf.js 6 releases the document and its worker through the loading task.
    await loadingTask.destroy()
  }
}
