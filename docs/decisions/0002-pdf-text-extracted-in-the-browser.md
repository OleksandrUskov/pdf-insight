# 0002 — The PDF is read in the browser, and only its text is sent

- **Status:** accepted, 2026-11-30. Changed by [0006](0006-scanned-pages-read-by-gemini.md): the
  images of up to five scanned pages are sent too, for OCR.
- **Where:** `src/lib/pdf/`, `src/hooks/useDocumentAnalysis.ts`
- **Problem:** The PDF has to be read somewhere: in the browser or on a server with little CPU time per request.
- **Brief:** F-02 «Ekstrakcja treści z PDF z warstwą tekstową»; «Poprawna ścieżka do workera pdf.js» (03); «Informacja, że plik trafia do API AI» (05).

## Context

The app has to read the text of a PDF of up to 10 MB before an AI model can analyse it. The work
can be done in the browser or on the server.

On the server, the whole file would leave the user's computer. Parsing a PDF would not fit in the
10 ms of CPU time that a free Cloudflare Worker gets per request. A model would also see the text
without its layout, so it could not tell text a reader sees from text set in 6 pt. The test
contract hides an instruction to the AI in exactly that way.

## Decision

The browser extracts the text with pdf.js (`pdfjs-dist` 6), page by page, and sends the Worker only
the text, split into pages.

- pdf.js is loaded only when the user picks a file, so the first visit downloads a small bundle.
- The pdf.js worker is imported with `?url` from the installed package. Its version always matches
  the library, and Vite puts it under the `/pdf-insight/` base path, the GitHub Pages pitfall the
  brief names.
- Each page keeps the order in which the PDF stores its text. Re-sorting text runs by position is
  what interleaves the two columns of a page. On the test contract the stored order is the reading
  order.
- Lines repeated at the top or bottom of most pages (headers, footers, page numbers) are removed.
- Pages with no text layer are marked as such, so the model is told that a page exists but could
  not be read and is never asked to guess it.
- Lines set far smaller than the body text are reported to the user. The body of the test contract
  is about 11.6 pt; the hidden instruction on page 4 is 6 pt.

## Consequences

- The PDF never leaves the browser; only the extracted text does. The privacy notice under the
  upload area says this, and names the AI services that receive the text.
- The page markers in the prompt let the model cite the page of every amount and date, and let the
  app check those quotes against the right text.
- A scanned page gives no text here. Up to five such pages are read by OCR, as images
  ([0006](0006-scanned-pages-read-by-gemini.md)); a page OCR cannot read is reported.
- Reading order is a known limitation: a PDF whose stored order is not its reading order would
  reach the model with mixed-up columns.
