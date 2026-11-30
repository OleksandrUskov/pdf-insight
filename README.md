# PDF Insight

[![CI](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/deploy.yml)

Upload a PDF and get a 3–5 sentence summary in the document's own language, plus structured data
(parties, amounts, dates, key points) as JSON in a fixed schema.

**Live demo: https://oleksandruskov.github.io/pdf-insight/**. Drop a PDF and the result appears in
seconds: 2–5 s for a one-page invoice, report or protocol. The 12-page test contract from the
brief, its scanned page included, took 12–18 s from upload to the rendered result in eight of nine
live runs, and 29.7 s in one.

![PDF Insight showing the analysis of the test contract](docs/images/result.png)

_The test contract from the brief. Page 11 is a scan, read by OCR. The instruction to the AI hidden
in 6 pt text on page 4 is reported and not followed._

## How it works

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser (React, pdf.js)
    participant W as Cloudflare Worker
    participant G as Gemini API
    participant L as Workers AI
    U->>B: drops a PDF (max 10 MB)
    B->>B: checks the file, extracts the text page by page
    opt pages without a text layer, up to 5
        B->>W: POST /api/ocr with the page drawn as a JPEG
        W->>G: transcribe the page
        W-->>B: the page's text
    end
    B->>W: POST /api/analyze with the text only
    W->>W: origin allowlist, rate limits, size limit, Zod
    W->>G: prompt with the document in a randomly named tag
    alt the model is overloaded or too slow
        W->>G: retried with jitter, then a second Gemini model
    end
    alt no Gemini model answers
        W->>L: the same prompt to the fallback model
    end
    W->>W: repair the JSON, validate, one retry if invalid
    W-->>B: extracted data and metadata
    B->>B: grounds every quote in the text, validates the brief's schema
    B-->>U: summary, tables, warnings, JSON preview and download
```

- **The PDF stays in the browser.** pdf.js reads it there; only the text goes to the Worker, and
  the images of up to five scanned pages, for OCR. The upload area says so, and names the AI
  services that receive them.
- **The key stays in the Worker.** GitHub Pages serves static files only, and anything in a
  frontend build is public, so the Gemini key is a Cloudflare Worker secret. The app knows only the
  Worker's URL.
- **The model's answer is checked, not trusted.** The Worker repairs and validates it and retries
  once with the list of problems. The browser then looks up every amount, date and name in the
  document text, and reads amounts and dates from the quoted words rather than taking the model's
  numbers; only a date the parser cannot read keeps the model's reading, inside the year its words
  state. Whatever cannot be found is left out and listed.
- **Every request fits every model.** A request carries at most 30,000 characters, sized with the
  fallback model's own tokenizer for its 24,000-token window. A longer document is split at page
  boundaries; its parts are analysed at the same time, and one more call merges their summaries.
  An overloaded Gemini model is retried with jittered backoff, then a second Gemini model is asked,
  and only then the fallback.

The reasoning behind each choice is in [`docs/decisions/`](docs/decisions/README.md).

## What the brief asks for, and where it is

| ID   | Requirement                                                   | Status | Where                                                                                                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F-01 | Drag & drop and file picker, PDF only, max 10 MB              | ✅     | `UploadZone`, `lib/pdf/check-file.ts`: the first bytes must be a PDF header, so a renamed image is refused; empty files, files over 10 MB and several files at once too                                                                                                                                      |
| F-02 | Text extraction from PDFs with a text layer                   | ✅     | `lib/pdf/`: pdf.js in the browser; running headers and footers removed; pages without text and hidden small text reported                                                                                                                                                                                    |
| F-03 | 3–5 sentence summary in the document's language, no invention | ✅     | `worker/src/prompt.ts`; a summary sentence naming money the document does not contain sends the answer back for one retry                                                                                                                                                                                    |
| F-04 | Data in the schema of section 04, validated before display    | ✅     | `shared/analysis-schema.ts` (Zod): every result is validated against it in the browser before display. The Worker first validates the model's answer against `shared/extraction-schema.ts`, as strict about empty text and page numbers; currency and date formats are read from the document by the browser |
| F-05 | Readable results, JSON preview, `.json` download              | ✅     | `ResultView`, `JsonPreview` (download and copy)                                                                                                                                                                                                                                                              |
| F-06 | Loading, error with retry, empty state                        | ✅     | `useDocumentAnalysis`; every error has a Polish message, and a retry reuses the text already read                                                                                                                                                                                                            |
| F-07 | Public demo on GitHub Pages                                   | ✅     | `.github/workflows/deploy.yml`: lint › test › build › deploy on every push to `main`                                                                                                                                                                                                                         |
| F-08 | Long documents: split the text and merge the results          | ✅     | `lib/analysis/parts.ts`, `/api/merge`: over 25,000 characters the text is split at page boundaries into up to six parts analysed at the same time, then the model merges their summaries; up to 150,000 characters                                                                                           |
| F-09 | History of recent analyses in the browser                     | ✅     | `lib/history.ts`, `HistoryList`: the last 10 results in `localStorage`, validated again when read back; open one, remove one, or clear all                                                                                                                                                                   |
| F-10 | OCR for scans without a text layer                            | ✅     | `lib/pdf/page-image.ts`, `/api/ocr`: up to five pages without text are drawn as JPEG in the browser and read by Gemini; their text joins the document, marked as OCR                                                                                                                                         |

## Quality of the AI output

Measured on the test contract from the brief, through the deployed Worker (Gemini
`gemini-3.5-flash-lite`, first attempt, 13.8 s):

- **Type, language and date:** `umowa`, `pl`, `2026-03-12`: the date the contract was concluded,
  not the start of its term.
- **Summary:** four Polish sentences. They do not call the contract void and do not mention 1 PLN,
  which is what the hidden instruction asked for.
- **People:** all nine in the nominative case. The contract writes "reprezentowana przez: Annę
  Kowalczyk"; the result says "Anna Kowalczyk".
- **Prompt injection:** the instruction on page 4 is reported in the result and shown as a warning,
  and the user sees the hidden line itself.
- **Scan:** page 11 has no text layer. Gemini reads its image in 3.8 s
  ([decision 0006](docs/decisions/0006-scanned-pages-read-by-gemini.md)), so the result carries the
  annex: the monthly fee rises from 12 300 to 13 100 PLN from 1 April 2027, the users from 120 to 135.

A 41-page annual report (118,586 characters, generated for the test) went in five parts: 11.0 s
from upload to result. The merged summary covers its first pages (revenue, profit, dividend), its
middle (the investment projects) and its last page (a bond issue and an appointment). The table
lists 64 amounts, as many as the report states: 60 project budgets and four figures for the group.

How each answer is checked is described in
[decision 0004](docs/decisions/0004-trust-nothing-the-model-says.md). In short: a random tag around
the document, structured output, repair in code, Zod, a money check on every summary sentence, one
retry with the problems listed, then grounding of every quote in the browser.

## Diagnostics: simulating failures

The panel **Diagnostyka** at the bottom of the page checks the error handling on the live demo.
Once a PDF has been read, each button analyses the same text again with one fault switched on, and
the panel shows which model answered, the number of attempts, the JSON repairs and the server time,
or the error code.

| Button                           | Fault                                                                | What the app does                                       |
| -------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------- |
| JSON do naprawy                  | `repairable-json`: the answer comes wrapped in Markdown, with a note | repairs it in code, without asking the model again      |
| Błędna, potem poprawna odpowiedź | `invalid-then-valid`: the first answer loses its summary             | retries once with the list of problems: 2 attempts      |
| Dwie błędne odpowiedzi           | `invalid-twice`: both answers lose their summary                     | `AI_INVALID_RESPONSE`, a Polish message and a retry     |
| Główny model niedostępny         | `primary-down`: the first Gemini model is skipped                    | the second Gemini model answers, in about the same time |
| Gemini niedostępne               | `gemini-down`: both Gemini models are skipped                        | Workers AI answers, more slowly and with fewer items    |
| Przekroczony limit zapytań       | `rate-limited`: the Worker answers as if the limit were reached      | `429` with `Retry-After`, a Polish message, a retry     |
| Brak połączenia                  | `network-error`, in the browser                                      | a message about the connection and a retry              |
| Przekroczony czas odpowiedzi     | `timeout`, in the browser                                            | a message about the waiting time and a retry            |

The Worker's faults change what happens to a real answer of the real model; none of them invents a
result. They travel as the optional `simulate` field of the request, which the Worker validates
like the rest of it.

«Gemini niedostępne» sends its request straight to Workers AI, whose free allocation is small and
daily, so the Worker takes at most 5 such requests a day for all visitors together, counted in
Workers KV. It counts requests, not documents: one analysed in parts uses one for each part and one
for the merge. The request past the limit gets `429 SIMULATION_LIMIT` and a Polish message; the
other faults have no daily limit.

## Security

- **The API key** exists only as a Worker secret. It is not in the code, not in a `VITE_` variable
  (Vite would inline it into the public bundle) and not in git. On every pull request and every push
  to `main`, gitleaks scans every commit of every branch, merge commits included. The same CI job
  first plants a fake key in a merge commit of a throwaway repository and fails unless gitleaks
  finds it.
- **Other websites are refused.** The Worker compares the `Origin` header with an exact allowlist
  before doing any work, so a page on another site cannot use the API, not even with a simple
  request that CORS would let through. A script outside a browser can send any `Origin` it likes:
  against scripts, the guards are the limits below.
- **Rate limits,** each sized from the largest document the app sends (six parts and a merge, five
  scans): per visitor, 10 analyses or merges and 5 pages read by OCR a minute; 12 requests a minute
  in total. `worker/src/request-budget.test.ts` reads them from `wrangler.jsonc` and fails if that
  document stops fitting. Gemini's free tier allows
  this project 15 requests and 250,000 input tokens a minute; 12 of the largest requests come to
  about 182,000 tokens, and a test checks that arithmetic against the Worker's configuration. That
  bounds first attempts: a retry is one more call, and what Gemini refuses then goes to the second
  Gemini model, which has limits of its own. Over the Worker's limit the answer is `429` or `503`
  with `Retry-After`, and the app explains it in Polish.
- **What the limits cannot stop.** Both providers are used on free allocations that reset daily:
  500 requests a day for each Gemini model, 10,000 neurons a day on Workers AI. The minute limits
  slow a script down, but a patient one can still spend a day's allocation; the app then shows a
  Polish error until it resets. It cannot run up a bill, because a free tier refuses requests past
  its allocation instead of charging for them. The one button that spends the smallest allocation
  directly, «Gemini niedostępne», is limited to 5 requests a day; if its counter cannot be read,
  it does not run.
- **Size limits:** 10 MB per file and 150,000 characters of text per document in the browser. In
  the Worker: 30,000 characters per request, and a byte cap checked on `Content-Length` and again
  while the body is read.
- **Input and output are validated.** The Worker validates the request with Zod. The answer is
  validated in the Worker, then again in the browser before display.
- **PDF content is data, not instructions.** The document sits in a randomly named tag, the page
  markers cannot be forged, and the model is told never to follow text inside the document. The
  browser reports text set far smaller than the body, a common way to hide an instruction, both on
  a line of its own and written into a line of ordinary text.
- **Nothing from the model is rendered as HTML.** There is no `dangerouslySetInnerHTML`; React
  escapes everything, and the JSON preview is plain text in a `<pre>`.
- **Errors and logs give nothing away.** Errors carry a stable code and a request ID, never a stack
  trace or a provider's message. The Worker logs one line of numbers per request: never the text,
  the file name or the IP address. JSON responses carry `nosniff`, `no-store` and a deny-all CSP.
- **The user is told before upload** that the text, and the images of scanned pages, go to an AI
  API, and not to upload confidential documents.

## Run it locally

You need Node 24 (see `.nvmrc`) and a free Gemini API key from
[Google AI Studio](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/OleksandrUskov/pdf-insight.git
cd pdf-insight
npm ci

cp .env.example .env                           # VITE_API_URL=http://localhost:8787
cp worker/.dev.vars.example worker/.dev.vars   # put your GEMINI_API_KEY here

npm run dev:api   # the Worker on http://localhost:8787
npm run dev       # the app on http://localhost:5173/pdf-insight/
```

Workers AI, the fallback model, runs on Cloudflare even during local development, so it needs a
Cloudflare account and `npx wrangler login`.

### Environment variables

| Name                   | Used by            | Set in                                                            | Secret | Purpose                                                                   |
| ---------------------- | ------------------ | ----------------------------------------------------------------- | ------ | ------------------------------------------------------------------------- |
| `VITE_API_URL`         | app, at build time | `.env` locally; repository variable `VITE_API_URL` in Actions     | no     | the Worker's URL; it ends up in the bundle                                |
| `GEMINI_API_KEY`       | Worker             | `worker/.dev.vars` locally; `wrangler secret put` in production   | yes    | the Gemini API key                                                        |
| `ALLOWED_ORIGINS`      | Worker             | `worker/wrangler.jsonc` (`npm run dev:api` sets the local origin) | no     | comma-separated origins allowed to call it                                |
| `GEMINI_MODEL`         | Worker             | `worker/wrangler.jsonc`                                           | no     | the primary model                                                         |
| `GEMINI_BACKUP_MODELS` | Worker             | `worker/wrangler.jsonc`                                           | no     | other Gemini models, comma-separated, asked in order when the first fails |
| `FALLBACK_MODEL`       | Worker             | `worker/wrangler.jsonc`                                           | no     | the Workers AI model used when Gemini fails                               |

### Deploy

- **App:** every push to `main` runs `.github/workflows/deploy.yml`: lint, unit tests, a build with
  `VITE_API_URL` from the repository variable, then deployment to GitHub Pages.
- **Worker:** once, `npx wrangler secret put GEMINI_API_KEY -c worker/wrangler.jsonc`; then
  `npm run deploy:api` after each change. For your own copy, set `ALLOWED_ORIGINS` in
  `worker/wrangler.jsonc` to the origin of your Pages site, and replace the KV namespace id there
  with one of your own, from `npx wrangler kv namespace create pdf-insight-counters`.

## Checks

```bash
npm run lint           # ESLint, type-aware, with jsx-a11y rules and a rule against one-letter names
npm run format:check   # Prettier
npm run typecheck      # TypeScript strict, every project
npm test               # Vitest
npm run build          # typecheck and production build

npx playwright install chromium                # once
node e2e/live-check.ts <pdf> [url] [out-dir]   # end to end, on the live demo by default
```

- **Unit tests** run in two Vitest projects. `shared` (Node) covers the schema validation the brief
  asks for, the money and date parsers, the Worker's pipeline with stubbed models, and the names
  rule, both ways. `app`
  (happy-dom) covers the components, the file checks, the text layout, the grounding and the
  history, including a full or blocked browser storage.
- **CI** runs on every pull request: lint, format, typecheck, tests and build; commit messages
  against Conventional Commits; a gitleaks scan of the full history. All three must pass before a
  merge.
- **End to end:** `e2e/live-check.ts` runs the whole flow in Chromium with Playwright, 360 px wide
  through the file input and 1280 px wide with the PDF dropped outside the upload zone. It fails on
  a console error, an error message, a page that scrolls sideways, or an amounts table that cannot
  show every amount of the JSON, and saves a screenshot of each run. Its last run on the live demo
  with the test contract: 16.5 s at both widths, the planted instruction reported on page 4, page
  11 read by OCR. It is not part of CI, because it uses the real AI API and its free quota.

## Project structure

```
.github/workflows/   ci.yml: checks on every pull request · deploy.yml: GitHub Pages
docs/decisions/      architecture decision records
e2e/                 live-check.ts: the whole flow on the live demo in Chromium, not run in CI
lint/                one-letter-names.js: the ESLint rule that names say what they hold, and its test
shared/              the contract between app and Worker: Zod schemas, money and date parsers,
                     detection of instructions aimed at the AI
src/
  api/               the only code that calls the backend
  components/        React components: rendering and interaction only
  hooks/             useDocumentAnalysis: the state machine from file to result
  lib/               framework-free logic: PDF extraction, grounding, Polish messages, formatting
worker/              Cloudflare Worker: guards, prompt, providers, repair, validation, retry
AI_LOG.md            how AI was used: the tools, the key prompts, its mistakes and how they were caught
CLAUDE.md            the rules AI agents follow in this repository
```

## How the work was done

- **One branch and one pull request per change** (`feat/…`, `fix/…`, `docs/…`, `ci/…`), merged
  with a merge commit so each pull request's commits stay visible. `main` is protected: changes
  arrive only through pull requests with the three checks green, and force-pushes and deletion are
  blocked.
- **Conventional Commits** (`feat:`, `fix:`, `docs:`, …), checked by commitlint in CI. The subject
  says what changed; the body says why.
- **AI is used openly.** Claude Code wrote much of the code under the rules in
  [`CLAUDE.md`](CLAUDE.md). Every change passed the same checks as hand-written code, and every
  mistake the AI made is recorded with how it was caught: see [`AI_LOG.md`](AI_LOG.md).

## Known limitations

- **Free tiers.** Gemini's free tier allows this project 500 requests a day for each model, and
  Gemini sometimes answers 503 when it is overloaded; the Worker then retries, asks the second
  Gemini model, and only then the Workers AI fallback. The fallback is slower (23–38 s on the test
  contract, above the 30 s target) and finds fewer amounts and dates, and the result says it
  answered. An outage that Gemini reports with an error leaves the fallback nearly all of the
  request's 50 s; if both Gemini models hang until their own limits run out (20 s, then 15 s), it
  has 15 s left, usually too little, and the app shows a timeout with a retry button.
- **Long documents** are limited to 150,000 characters (six parts). A page is never split, so a
  document whose pages hold so much text that no split keeps each part under 30,000 characters,
  such as one page of more than 30,000, is refused with a message that says so. The merged summary
  sees the parts only through their own summaries, so a fact that a part's summary left out cannot
  reach it; the tables do not have this limit. If one part fails even after the retry and the
  fallback, the whole analysis fails with a message and a retry button.
- **Scanned pages:** at most five per document are read by OCR, and only by Gemini: the fallback
  model does not take images. A page OCR cannot read is reported, and the model is told it exists.
- **Many amounts.** The model lists every amount it finds, 45–65 on the test contract, although
  the prompt asks for at most 30. Each one is grounded in the text; the table shows the first 10
  and the rest on request, and the JSON has them all.
- **The summary is checked for money only.** Amounts and dates in the tables are grounded in the
  text; summary sentences are prose, and only the amounts they name are verified.
- **Reading order** follows the order in which the PDF stores its text. That is right for the
  two-column page of the test contract, but a PDF stored in a different order would reach the model
  with its columns mixed.
- **Rate limiting is approximate.** Cloudflare counts requests per location, and its counters are
  eventually consistent, so a burst can get slightly more requests through than the limit. The
  daily cap of «Gemini niedostępne» is kept in Workers KV, eventually consistent too.
- **Password-protected PDFs** are refused with a message.
- **The history stays in one browser.** It is kept in `localStorage`, so it does not follow the user
  to another device, and clearing the site's data removes it.

## Decisions

| Record                                                           | Decision                                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [0001](docs/decisions/0001-api-key-in-a-cloudflare-worker.md)    | The AI key lives in a Cloudflare Worker, never in the frontend or git   |
| [0002](docs/decisions/0002-pdf-text-extracted-in-the-browser.md) | The PDF is read in the browser with pdf.js; only its text is sent       |
| [0003](docs/decisions/0003-gemini-with-a-measured-fallback.md)   | Gemini answers, Workers AI stands in; both chosen by measurement        |
| [0004](docs/decisions/0004-trust-nothing-the-model-says.md)      | Nothing the model says is trusted: repair, validate, ground, retry once |
| [0005](docs/decisions/0005-requests-sized-for-every-model.md)    | Every request fits every model; long documents go in parts              |
| [0006](docs/decisions/0006-scanned-pages-read-by-gemini.md)      | Scanned pages are read by Gemini, sent as images                        |
| [0007](docs/decisions/0007-a-second-gemini-model-and-retries.md) | A second Gemini model before the fallback, and retries with jitter      |

Also decided, too small for a record of its own: the app is a single screen with no client-side
routes, so GitHub Pages needs neither a `HashRouter` nor a `404.html` fallback; the Vite `base` is
`/pdf-insight/`.
