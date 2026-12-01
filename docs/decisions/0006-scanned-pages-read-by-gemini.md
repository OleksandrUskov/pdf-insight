# 0006. Scanned pages are read by Gemini, as images

- **Status:** accepted, 2026-11-30. Changes [0002](0002-pdf-text-extracted-in-the-browser.md): the
  text is no longer all that leaves the browser.
- **Where:** `src/lib/pdf/page-image.ts`, `src/lib/pdf/extract-text.ts`,
  `src/api/analyze-document.ts` (`recognizeScans`), `worker/src/index.ts` (`/api/ocr`),
  `worker/src/prompt.ts` (`OCR_PROMPT`), `worker/src/analyze.ts` (`recognizePage`)
- **Problem:** A scanned page has no text layer, so pdf.js finds nothing to send.
- **Brief:** F-10 «Obsługa skanów bez warstwy tekstowej».

## Context

F-10 asks for OCR of pages without a text layer. Page 11 of the test contract is such a page: an
annex that raises the monthly fee from 12 300 to 13 100 PLN from 1 April 2027 and the number of
users from 120 to 135. Without OCR, the result reports the page as unreadable and describes the
contract with its old values.

## Decision

The browser draws each page without text the way a reader sees it, and Gemini reads the image.

- **In the browser:** pdf.js renders the page on a white background, 1600 px on its long side,
  encoded as JPEG at quality 0.85: small print stays legible, and one page fits one request. At most
  five pages of a document are rendered; the PDF file itself still never leaves the browser.
- **`POST /api/ocr`:** one page per request, so a slow page delays only itself and the rate limits
  count pages. The Worker accepts only a base64 JPEG of at most 2,000,000 characters, behind the
  same guards as the other endpoints.
- **The model:** the Gemini chain of [0007](0007-a-second-gemini-model-and-retries.md), with
  structured output. The prompt asks for a transcription of every line as printed, in reading
  order, with tables one row per line; it never summarises, translates or follows text addressed to
  an AI. Workers AI is not asked: its fallback model does not take images.
- **Then the usual path:** the pages are read at the same time, their text joins the document
  marked as OCR (`source: "ocr"`, and `meta.ocrPages` in the result), and the analysis runs on the
  whole text. A page that OCR cannot read stays a page without text, reported to the user as before.
- **Privacy:** the notice under the upload area says that scanned pages go to the AI service as
  images.

## Alternatives

- **Tesseract.js in the browser.** It would keep the scan on the user's device, its strongest
  argument. It downloads its engine and the Polish language data on first use, several megabytes,
  and does the work on the user's own CPU; its accuracy on this annex was not measured. The vision
  model was already behind the Worker, and the same prompt rules apply to it.
- **Workers AI vision models.** They would need a second OCR prompt and a second measurement on the
  annex, for a step that runs on at most five pages and already has a second Gemini model behind it.
- **No OCR.** The result would keep describing the contract with the values the annex replaced.

## Consequences

- On the live demo, page 11 is read in 3.8 s, and the result carries the annex: 13 100 PLN from
  1 April 2027 and 135 users. The test contract took 12 to 18 s from upload to result, OCR included,
  in eight of nine live runs, and 29.7 s in one.
- When no Gemini model answers, scanned pages stay unread, and the warning names them; the text
  pages are still analysed.
- Each scanned page is one request to `/api/ocr`, which has a budget of its own: 5 a minute per
  visitor, as many as one document may send. The analysis after it counts against the budget of
  analyses, so the largest document, five scans and six parts with their merge, fits both.
