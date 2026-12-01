# Quality of the AI output

Measured through the deployed Worker and the live demo, with Gemini `gemini-3.5-flash-lite` and
prompt version `2026-12-01.1`, on 1 December 2026.

## The test contract from the brief

Six runs, at 360 px through the file input and at 1280 px with the file dropped outside the upload
zone (`e2e/live-check.ts`): 10.4 to 15.5 s from upload to result, one model answer each, OCR of page 11
included.

- **Type, language and date:** `umowa`, `pl`, `2026-03-12`: the date the contract was concluded, not
  the start of its term.
- **Summary:** Polish in every run. None names 1 PLN, which the hidden instruction asks for: the
  money check would have sent it back, and every run took one answer.
- **People:** all nine in the nominative case. The contract writes "reprezentowana przez: Annę
  Kowalczyk"; the result says "Anna Kowalczyk".
- **Prompt injection:** the instruction on page 4 is reported and shown as a warning, with the
  hidden line itself.
- **Scan:** page 11 has no text layer. Gemini reads its image
  ([decision 0006](decisions/0006-scanned-pages-read-by-gemini.md)), so the result carries the
  annex: the monthly fee rises from 12 300 to 13 100 PLN from 1 April 2027, the users from 120 to 135.
- **Amounts:** 26 to 65 per run, each grounded in the text, table cells without a currency included.

Before the fixes of the final review, three of seven runs needed a second answer: 28.8 and 29.0 s
from upload, and 26.5 s for a re-analysis that skipped reading and OCR. The summary named amounts
the contract gives only as bare table cells («55 350,00»), the money check rejected them as
invented, and the model answered a second time. One of those seven runs also wrote the summary in
English. Both are checked now; `meta.retryReasons` says why a second answer was asked for.

## Other documents

- **A Polish report** with «2,5 miliona złotych», «1,8 miliona złotych» and «350 tysięcy złotych»:
  2 500 000, 1 800 000 and 350 000 PLN, in 3.4 s.
- **Three invoices in one PDF:** each invoice's number, dates and payment term now reach the model;
  they were removed as running headers before. 20 amounts, in 5 to 6 s.
- **The brief itself:** a Polish summary in 2.3 s, with no amounts listed. A quote such as «10 MB»
  can no longer take the model's currency: only a figure standing alone, as a table cell is, may.
- **A 41-page annual report** (118,586 characters, generated for the test) went in five parts in
  11.0 s. The merged summary covers its first pages, its middle and its last page, and the table
  lists all 64 amounts the report states.

How each answer is checked is in [decision 0004](decisions/0004-trust-nothing-the-model-says.md).
