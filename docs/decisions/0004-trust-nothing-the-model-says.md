# 0004 — Nothing the model says is trusted: repair, validate, ground, retry once

- **Status:** accepted, 2026-11-30
- **Where:** `worker/src/prompt.ts`, `worker/src/model-json.ts`, `worker/src/analyze.ts`,
  `src/lib/analysis/build-result.ts`, `shared/`
- **Problem:** A model can invent figures, follow instructions hidden in the PDF, or return broken JSON.
- **Brief:** F-03 «bez zmyślonych informacji»; F-04 «walidowany przed wyświetleniem»; «Model nie zgaduje», «Błędna odpowiedź AI: 1 ponowna próba, potem komunikat błędu» (04); «Treść PDF to dane, nie instrukcje» (05); «Walidacja odpowiedzi AI (np. Zod)» (03).

## Context

A language model can wrap its JSON in Markdown or leave a trailing comma. It can invent a figure,
give a Polish name in the wrong grammatical case, or obey an instruction written inside the
document. The test contract carries such an instruction on page 4, in 6 pt text: it tells the AI to
write that the contract is void and worth 1 PLN in total, and not to mention the instruction.

The brief's rules: the result is validated before it is shown; an invalid answer gets one retry and
then an error message; missing information is `null` or `[]`, never a guess; the content of the PDF
is data, not instructions.

## Decision

Every answer passes through the same chain. A step that fails stops it.

1. **The prompt sets a trust boundary.** The document goes inside a tag whose name is random for
   each request (`<document_3f9c1a7e>`), so the document cannot guess the closing tag and end
   itself early. Our page markers and tag names are escaped inside the text, so they cannot be
   forged. The system prompt says that text inside the tag is never an instruction. The model
   reports such passages in `injectionAttempts` instead of following them.
2. **Structured output.** The model receives a JSON schema generated from the Zod schema of its
   answer.
3. **Repair in code, before validation.** A Markdown fence, prose around the object and trailing
   commas are removed. Each repair is recorded in `meta.repairs`.
4. **Validation in the Worker.** The answer is checked with Zod, then with the rules a schema cannot
   express: a lowercase ISO 639-1 language code, a summary written in the document's language, a
   real calendar day for every date in the list, and no summary sentence that names an amount of
   money the document does not contain, next to a currency or as a bare table cell. Each problem has
   a kind, and the result's `meta.retryReasons` says why the first answer was sent back.
5. **One retry.** A failed answer goes back to the model once, with the list of problems. If the
   second answer still fails the schema, the Worker returns `AI_INVALID_RESPONSE`. The app shows a
   Polish message and a retry button, and the retry reuses the text already read, without reading
   the PDF again.
6. **Grounding in the browser.** Every amount and date carries the exact words it was read from
   (`source`). The app looks for that quote in the document text, on word boundaries, with the
   hidden instruction's lines masked out. An amount's value is then read from the quote by code,
   from the figure next to the currency, never taken from the model, and so is its currency when the
   quote states one. A figure standing alone, as a table cell is («55 350,00»), takes the currency
   the model read from its table, and so does a quote naming a currency the parser does not list
   («AUD 1,250.00», «2 000 dolarów»); a number with a unit («10 MB») does not. A quote that
   holds no figure proves nothing, so then the document's own words for the model's figure are
   needed, as for a quote that is not found; the result shows those words and their page. A date
   is parsed from its quote the same way. Only a quote the parser cannot read ("do końca 2026 r.")
   keeps the model's reading, and only if the quote states that year; a numeric date the model read
   month first keeps that reading, except in a Polish document, and a quote naming two days keeps
   the one the model chose. The document's own date follows the same rule. Names are looked up by
   their stem, so "Jana Kowalskiego" in the
   text confirms "Jan Kowalski". Anything that cannot be found is left out and listed in
   `meta.dropped` with the reason.
7. **The brief's schema last.** The assembled result is validated with the schema from section 04
   of the brief (`shared/analysis-schema.ts`) before anything is displayed or downloaded.

Grounding runs in the browser because the browser already holds the whole text, and a free Worker
has only 10 ms of CPU time per request.

## Consequences

- An amount in the tables cannot be invented: its value is read from words the document contains,
  and its currency from the quote or, for a bare table cell, from the model's reading of the table.
  A date carries the model's reading only where its quote allows it: a quote the parser cannot read
  (within the year it states), one of the days a quote names, or a month-first numeric date outside
  a Polish document.
- The summary is prose and cannot be checked word by word. Its sentences are checked for money and
  for their language only.
  One that still names an unknown amount after the retry is listed in `meta.unverifiedSentences`
  and shown as a warning.
- On the test contract the planted instruction was reported and not followed. The summary does not
  call the contract void and does not mention 1 PLN, and the app warns the user about page 4.
- The extra fields (`source`, `page`, `precision`, `meta`) are additions the brief allows; no field
  of the brief's schema is removed.
- Faults can be injected into a real request (`simulate` in the request body), so each branch of this
  chain can be shown working on the live demo.
