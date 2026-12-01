import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Analysis } from '../../shared/analysis-schema'
import type { AnalyzeResponse } from '../../shared/api'
import { briefExample } from '../../shared/fixtures/brief-example'
import { analyzeText, ApiError, recognizeScans } from '../api/analyze-document'
import { buildResult } from '../lib/analysis/build-result'
import { checkFile } from '../lib/pdf/check-file'
import type { ExtractedDocument } from '../lib/pdf/extract-text'
import { extractText } from '../lib/pdf/extract-text'
import { useDocumentAnalysis } from './useDocumentAnalysis'

vi.mock('../api/analyze-document', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/analyze-document')>()),
  analyzeText: vi.fn(),
  recognizeScans: vi.fn(),
}))
vi.mock('../lib/pdf/check-file', () => ({ checkFile: vi.fn() }))
vi.mock('../lib/pdf/extract-text', () => ({ extractText: vi.fn() }))
vi.mock('../lib/analysis/build-result', () => ({ buildResult: vi.fn() }))

const pdf = (name: string) => new File(['%PDF-1.7'], name, { type: 'application/pdf' })

const textDocument = (fileName: string): ExtractedDocument => ({
  fileName,
  pageCount: 1,
  pages: [{ pageNumber: 1, text: 'Umowa serwisowa nr 7/2026', source: 'text' }],
  smallText: [],
})

const scanOnly: ExtractedDocument = {
  fileName: 'skan.pdf',
  pageCount: 1,
  pages: [
    {
      pageNumber: 1,
      text: '',
      source: 'none',
      image: { mimeType: 'image/jpeg', data: 'aGVsbG8=' },
    },
  ],
  smallText: [],
}

const answer = { response: {} as AnalyzeResponse, parts: 1 }

beforeEach(() => {
  vi.mocked(checkFile).mockReset().mockResolvedValue(null)
  vi.mocked(extractText)
    .mockReset()
    .mockImplementation((file: File) => Promise.resolve(textDocument(file.name)))
  vi.mocked(recognizeScans)
    .mockReset()
    .mockImplementation((document) => Promise.resolve(document))
  vi.mocked(analyzeText).mockReset().mockResolvedValue(answer)
  vi.mocked(buildResult)
    .mockReset()
    .mockImplementation((_response, document) => ({
      ...briefExample,
      document: { ...briefExample.document, fileName: document.fileName },
    }))
})

describe('useDocumentAnalysis', () => {
  it('keeps the error of a long document when another part answers after it', async () => {
    vi.mocked(analyzeText).mockImplementation((_request, options) => {
      options?.onProgress?.({ done: 0, total: 2, merging: false })
      setTimeout(() => {
        options?.onProgress?.({ done: 1, total: 2, merging: false })
      }, 5)
      return Promise.reject(new ApiError('RATE_LIMITED'))
    })
    const { result } = renderHook(() => useDocumentAnalysis())

    await act(() => result.current.analyzeFile(pdf('raport.pdf')))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

    expect(result.current.state).toMatchObject({ step: 'error', problem: 'RATE_LIMITED' })
  })

  it('reports a file the browser cannot read, instead of staying on opening it', async () => {
    vi.mocked(checkFile).mockRejectedValue(new DOMException('gone', 'NotReadableError'))
    const { result } = renderHook(() => useDocumentAnalysis())

    await act(() => result.current.analyzeFile(pdf('umowa.pdf')))

    expect(result.current.state).toMatchObject({ step: 'error', problem: 'unreadable' })
  })

  it('offers a retry when OCR failed for every scan, and the retry reads the scans again', async () => {
    vi.mocked(extractText).mockResolvedValue(scanOnly)
    vi.mocked(recognizeScans)
      .mockResolvedValueOnce(scanOnly)
      .mockResolvedValueOnce({
        ...scanOnly,
        pages: [{ pageNumber: 1, text: 'ANEKS NR 1', source: 'ocr' }],
      })
    const { result } = renderHook(() => useDocumentAnalysis())

    await act(() => result.current.analyzeFile(pdf('skan.pdf')))
    expect(result.current.state).toMatchObject({
      step: 'error',
      problem: 'OCR_FAILED',
      canRetry: true,
    })

    act(() => {
      result.current.analyzeAgain()
    })

    await waitFor(() => {
      expect(result.current.state.step).toBe('done')
    })
    expect(recognizeScans).toHaveBeenCalledTimes(2)
  })

  it('says a document whose scans hold no text has no text, without a retry', async () => {
    const answered = { ...scanOnly, pages: [{ pageNumber: 1, text: '', source: 'none' as const }] }
    vi.mocked(extractText).mockResolvedValue(scanOnly)
    vi.mocked(recognizeScans).mockResolvedValue(answered)
    const { result } = renderHook(() => useDocumentAnalysis())

    await act(() => result.current.analyzeFile(pdf('zdjecie.pdf')))

    expect(result.current.state).toMatchObject({
      step: 'error',
      problem: 'no-text',
      canRetry: false,
    })
  })

  it('keeps the newer file when the older one answers late', async () => {
    let answerOlder: (value: typeof answer) => void = () => undefined
    vi.mocked(analyzeText)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerOlder = resolve
          }),
      )
      .mockResolvedValueOnce(answer)
    const { result } = renderHook(() => useDocumentAnalysis())

    let older: Promise<void> = Promise.resolve()
    act(() => {
      older = result.current.analyzeFile(pdf('stara.pdf'))
    })
    // The older file must be waiting for its answer before the newer one is picked.
    await waitFor(() => {
      expect(analyzeText).toHaveBeenCalledOnce()
    })
    await act(() => result.current.analyzeFile(pdf('nowa.pdf')))
    await act(async () => {
      answerOlder(answer)
      await older
    })

    expect(result.current.state).toMatchObject({
      step: 'done',
      result: { document: { fileName: 'nowa.pdf' } },
    })
  })

  it('runs a fault from the diagnostics panel on the document already read', async () => {
    const { result } = renderHook(() => useDocumentAnalysis())
    await act(() => result.current.analyzeFile(pdf('umowa.pdf')))

    act(() => {
      result.current.analyzeAgain('invalid-then-valid')
    })

    await waitFor(() => {
      expect(analyzeText).toHaveBeenCalledTimes(2)
    })
    expect(vi.mocked(analyzeText).mock.calls[1]?.[0]).toMatchObject({
      simulate: 'invalid-then-valid',
    })
    expect(extractText).toHaveBeenCalledOnce()
  })

  it('hands a new result to onResult with the text it was made from', async () => {
    const onResult = vi.fn<(result: Analysis, document: ExtractedDocument) => void>()
    const { result } = renderHook(() => useDocumentAnalysis({ onResult }))

    await act(() => result.current.analyzeFile(pdf('umowa.pdf')))

    expect(onResult).toHaveBeenCalledOnce()
    const [saved, analysed] = onResult.mock.calls[0] ?? []
    expect(saved?.document.fileName).toBe('umowa.pdf')
    expect(analysed).toEqual(textDocument('umowa.pdf'))
  })

  it('opens a saved result with the id of its entry, and closes it back to the empty page', () => {
    const { result } = renderHook(() => useDocumentAnalysis())

    act(() => {
      result.current.showSaved({
        id: 'a',
        savedAt: '2026-11-30T15:40:00.000Z',
        analysis: briefExample,
      })
    })
    expect(result.current.state).toMatchObject({ step: 'done', document: null, entryId: 'a' })

    act(() => {
      result.current.closeResult()
    })
    expect(result.current.state).toEqual({ step: 'idle' })
  })
})
