import { useCallback, useRef, useState } from 'react'
import { readProblemMessage, type ReadProblem } from '../lib/messages'
import { checkFile } from '../lib/pdf/check-file'
import type { ExtractedDocument } from '../lib/pdf/extract-text'
import { ExtractionError } from '../lib/pdf/extraction-error'

/** pdf.js is about half a megabyte: it is fetched when the first file is picked, not on page load. */
async function loadExtractor() {
  const { extractText } = await import('../lib/pdf/extract-text')
  return extractText
}

export type AnalysisState =
  | { step: 'idle' }
  | { step: 'reading'; fileName: string; pagesRead: number; pageCount: number | null }
  | { step: 'read'; document: ExtractedDocument }
  | { step: 'error'; message: string }

function errorState(problem: ReadProblem, file?: File): AnalysisState {
  return { step: 'error', message: readProblemMessage(problem, file) }
}

/** The whole path from a picked file to its result, as one state the UI renders. */
export function useDocumentAnalysis() {
  const [state, setState] = useState<AnalysisState>({ step: 'idle' })
  // Each file starts a new run; a run that a newer file replaced must not overwrite its state.
  const currentRun = useRef(0)

  const analyzeFile = useCallback(async (file: File) => {
    const run = ++currentRun.current
    const isCurrent = () => run === currentRun.current

    setState({ step: 'reading', fileName: file.name, pagesRead: 0, pageCount: null })

    const problem = await checkFile(file)
    if (!isCurrent()) return
    if (problem) {
      setState(errorState(problem, file))
      return
    }

    let extractText: Awaited<ReturnType<typeof loadExtractor>>
    try {
      extractText = await loadExtractor()
    } catch {
      if (isCurrent()) setState(errorState('reader-unavailable'))
      return
    }

    try {
      const document = await extractText(file, (pagesRead, pageCount) => {
        if (isCurrent()) setState({ step: 'reading', fileName: file.name, pagesRead, pageCount })
      })
      if (!isCurrent()) return
      setState(
        document.pages.some((page) => page.hasTextLayer)
          ? { step: 'read', document }
          : errorState('no-text'),
      )
    } catch (error) {
      if (isCurrent()) {
        setState(errorState(error instanceof ExtractionError ? error.problem : 'unreadable'))
      }
    }
  }, [])

  const reportTooManyFiles = useCallback(() => {
    currentRun.current++
    setState(errorState('too-many-files'))
  }, [])

  return { state, analyzeFile, reportTooManyFiles }
}
