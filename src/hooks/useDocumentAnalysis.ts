import { useCallback, useRef, useState } from 'react'
import { MAX_DOCUMENT_CHARS, type AnalyzeRequest, type Simulation } from '../../shared/api'
import type { Analysis } from '../../shared/analysis-schema'
import {
  analyzeText,
  ApiError,
  recognizeScans,
  type ClientFault,
  type PartsProgress,
} from '../api/analyze-document'
import { buildResult } from '../lib/analysis/build-result'
import { analysisProblemMessage, type AnalysisProblem } from '../lib/analysis-messages'
import type { HistoryEntry } from '../lib/history'
import { readProblemMessage, type ReadProblem } from '../lib/messages'
import { checkFile } from '../lib/pdf/check-file'
import type { ExtractedDocument } from '../lib/pdf/extract-text'
import { ExtractionError } from '../lib/pdf/extraction-error'

export type AnalysisState =
  | { step: 'idle' }
  | { step: 'reading'; fileName: string; pagesRead: number; pageCount: number | null }
  /** Scanned pages are being read by OCR (F-10). */
  | { step: 'recognizing'; fileName: string; done: number; total: number }
  /** `progress` is set for a long document analysed in parts (F-08). */
  | { step: 'analyzing'; document: ExtractedDocument; progress: PartsProgress | null }
  /**
   * A result opened from the history has no `document`: the PDF is not read again. `savedAt` says
   * when it was saved, and is null for a result just produced.
   */
  | {
      step: 'done'
      result: Analysis
      document: ExtractedDocument | null
      savedAt: string | null
      /** The history entry it was opened from: removing that entry closes it. */
      entryId?: string
      /** The run that showed it: every result shown is a new run, even the same one opened twice. */
      run: number
    }
  /**
   * `document` is kept when reading worked and only the analysis failed, so it can be retried.
   * `problem` is the machine-readable cause, shown by the diagnostics panel.
   */
  | {
      step: 'error'
      problem: ReadProblem | AnalysisProblem
      message: string
      document: ExtractedDocument | null
      canRetry: boolean
    }

/** A fault the diagnostics panel injects: on the server (Simulation) or in the browser (ClientFault). */
export type Fault = Simulation | ClientFault

/** pdf.js is about half a megabyte: it is fetched when the first file is picked, not on page load. */
async function loadExtractor() {
  const { extractText } = await import('../lib/pdf/extract-text')
  return extractText
}

function readError(problem: ReadProblem, file?: File): AnalysisState {
  return {
    step: 'error',
    problem,
    message: readProblemMessage(problem, file),
    document: null,
    canRetry: false,
  }
}

function analysisError(problem: AnalysisProblem, document: ExtractedDocument): AnalysisState {
  return { step: 'error', problem, document, ...analysisProblemMessage(problem) }
}

function toRequest(document: ExtractedDocument, simulate?: Simulation): AnalyzeRequest {
  return {
    pageCount: document.pageCount,
    pages: document.pages.map((page) => ({
      page: page.pageNumber,
      text: page.source === 'none' ? '' : page.text,
      source: page.source,
    })),
    ...(simulate ? { simulate } : {}),
  }
}

const isClientFault = (fault: Fault): fault is ClientFault =>
  fault === 'network-error' || fault === 'timeout'

interface Options {
  /** Called once for every new result, with the text it was made from, e.g. to save it. */
  onResult?: (result: Analysis, document: ExtractedDocument) => void
}

/** The whole path from a picked file to its result, as one state the UI renders. */
export function useDocumentAnalysis({ onResult }: Options = {}) {
  const [state, setState] = useState<AnalysisState>({ step: 'idle' })
  // Each file starts a new run; a run that a newer file replaced must not overwrite its state.
  const currentRun = useRef(0)

  /**
   * Reads the scans of a document (F-10), then analyses it. A scan whose OCR request failed keeps
   * its image, so a retry reads it again; the retry after any error starts here as well.
   */
  const analyze = useCallback(
    async (scanned: ExtractedDocument, run: number, fault?: Fault) => {
      const isCurrent = () => run === currentRun.current
      const document = await recognizeScans(scanned, (done, total) => {
        if (isCurrent()) setState({ step: 'recognizing', fileName: scanned.fileName, done, total })
      })
      if (!isCurrent()) return
      if (!document.pages.some((page) => page.source !== 'none')) {
        // Nothing to analyse: either OCR failed and can be tried again, or the scans hold no text.
        const ocrFailed = document.pages.some((page) => page.image)
        setState(ocrFailed ? analysisError('OCR_FAILED', document) : readError('no-text'))
        return
      }
      const characters = document.pages.reduce((sum, page) => sum + page.text.length, 0)
      if (characters > MAX_DOCUMENT_CHARS) {
        setState(analysisError('DOCUMENT_TOO_LONG', document))
        return
      }

      setState({ step: 'analyzing', document, progress: null })
      // The parts of a long document answer independently: one that answers after another has
      // failed must not bring back the progress and hide the error.
      let settled = false
      let result: Analysis
      try {
        const serverFault = fault && !isClientFault(fault) ? fault : undefined
        const clientFault = fault && isClientFault(fault) ? fault : undefined
        const { response, parts } = await analyzeText(toRequest(document, serverFault), {
          clientFault,
          onProgress: (progress) => {
            if (isCurrent() && !settled) setState({ step: 'analyzing', document, progress })
          },
        })
        settled = true
        if (!isCurrent()) return
        result = buildResult(response, document, new Date(), parts)
      } catch (error) {
        settled = true
        if (!isCurrent()) return
        setState(
          analysisError(error instanceof ApiError ? error.problem : 'RESULT_INVALID', document),
        )
        return
      }
      setState({ step: 'done', result, document, savedAt: null, run })
      // Outside the try: a failure to save the result must not turn it into an analysis error.
      onResult?.(result, document)
    },
    [onResult],
  )

  const analyzeFile = useCallback(
    async (file: File, fault?: Fault) => {
      const run = ++currentRun.current
      const isCurrent = () => run === currentRun.current

      setState({ step: 'reading', fileName: file.name, pagesRead: 0, pageCount: null })
      let problem: Awaited<ReturnType<typeof checkFile>>
      try {
        problem = await checkFile(file)
      } catch {
        // The browser could not read the file at all: moved, deleted or still in the cloud.
        if (isCurrent()) setState(readError('unreadable'))
        return
      }
      if (!isCurrent()) return
      if (problem) {
        setState(readError(problem, file))
        return
      }

      let extractText: Awaited<ReturnType<typeof loadExtractor>>
      try {
        extractText = await loadExtractor()
      } catch {
        if (isCurrent()) setState(readError('reader-unavailable'))
        return
      }

      let document: ExtractedDocument
      try {
        document = await extractText(file, (pagesRead, pageCount) => {
          if (isCurrent()) setState({ step: 'reading', fileName: file.name, pagesRead, pageCount })
        })
      } catch (error) {
        if (isCurrent()) {
          setState(readError(error instanceof ExtractionError ? error.problem : 'unreadable'))
        }
        return
      }
      if (!isCurrent()) return
      await analyze(document, run, fault)
    },
    [analyze],
  )

  /** The document read in this visit, which can be analysed again; a saved result has none. */
  const readDocument = state.step === 'done' || state.step === 'error' ? state.document : null

  /**
   * Runs the analysis again on the document already read, without reading the PDF again: the
   * retry after an error, and every run of the diagnostics panel, with its fault.
   */
  const analyzeAgain = useCallback(
    (fault?: Fault) => {
      if (readDocument) void analyze(readDocument, ++currentRun.current, fault)
    },
    [analyze, readDocument],
  )

  const reportTooManyFiles = useCallback(() => {
    currentRun.current++
    setState(readError('too-many-files'))
  }, [])

  /** Shows a saved result as it was, without reading the PDF or calling the AI again. */
  const showSaved = useCallback((entry: HistoryEntry) => {
    const run = ++currentRun.current
    setState({
      step: 'done',
      result: entry.analysis,
      document: null,
      savedAt: entry.savedAt,
      entryId: entry.id,
      run,
    })
  }, [])

  /** Back to the empty page, for a saved result whose history entry is gone. */
  const closeResult = useCallback(() => {
    setState({ step: 'idle' })
  }, [])

  return {
    state,
    canAnalyzeAgain: readDocument !== null,
    analyzeFile,
    analyzeAgain,
    reportTooManyFiles,
    showSaved,
    closeResult,
  }
}
