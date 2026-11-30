# PDF Insight

[![CI](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/deploy.yml)

Upload a PDF and get a 3–5 sentence summary in the document's own language, plus structured data
(parties, amounts, dates, key points) as JSON in the brief's schema.

**Live demo: https://oleksandruskov.github.io/pdf-insight/**. A short document takes 2–6 s. The
12-page test contract from the brief, its scanned page included, took 10–16 s from upload to result
in six live runs on 1 December 2026.

![PDF Insight showing the analysis of the test contract](docs/images/result.png)

_The test contract from the brief. Page 11 is a scan, read by OCR. The instruction to the AI hidden
in 6 pt text on page 4 is reported and not followed._

## What the brief asks for, and where it is

| ID   | Requirement                                                   | Status | Where                                                                                        |
| ---- | ------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------- |
| F-01 | Drag & drop and file picker, PDF only, max 10 MB              | ✅     | `UploadZone`, `lib/pdf/check-file.ts`: the first bytes must be a PDF header                  |
| F-02 | Text extraction from PDFs with a text layer                   | ✅     | `lib/pdf/`: pdf.js in the browser; running headers removed, hidden small text reported       |
| F-03 | 3–5 sentence summary in the document's language, no invention | ✅     | `worker/src/prompt.ts`; the Worker checks the summary's money and language (`analyze.ts`)    |
| F-04 | Data in the schema of section 04, validated before display    | ✅     | `shared/analysis-schema.ts` (Zod), checked in the browser before anything is shown           |
| F-05 | Readable results, JSON preview, `.json` download              | ✅     | `ResultView`, `JsonPreview`: download near the top of the result and with the preview        |
| F-06 | Loading, error with retry, empty state                        | ✅     | `App`, `useDocumentAnalysis`: Polish messages; a retry reuses the text already read          |
| F-07 | Public demo on GitHub Pages                                   | ✅     | `.github/workflows/deploy.yml`: lint › test › build › deploy on every push to `main`         |
| F-08 | Long documents: split the text and merge the results          | ✅     | `lib/analysis/parts.ts`, `/api/merge`: over 25,000 characters, up to six parts and a merge   |
| F-09 | History of recent analyses in the browser                     | ✅     | `lib/history.ts`, `HistoryList`: the last 10 results, validated again when read back         |
| F-10 | OCR for scans without a text layer                            | ✅     | `lib/pdf/page-image.ts`, `/api/ocr`: up to five pages without text, read by Gemini as images |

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
    W->>W: repair the JSON, validate, one retry if a check fails
    W-->>B: extracted data and metadata
    B->>B: grounds every quote in the text, validates the brief's schema
    B-->>U: summary, tables, warnings, JSON preview and download
```

- **The PDF stays in the browser.** pdf.js reads it there; only the text goes out, and the images of
  up to five scanned pages for OCR. The page says so before upload and names the AI services.
- **The key stays in the Worker.** GitHub Pages serves static files only, and anything in a frontend
  build is public, so the Gemini key is a Cloudflare Worker secret. The app knows only the Worker's
  URL.
- **The model's answer is checked, not trusted.** The Worker validates it, checks the summary's
  money and language, and retries once with the list of problems. The browser then looks up every
  amount, date and name in the document and reads each value from the document's own words
  ([decision 0004](docs/decisions/0004-trust-nothing-the-model-says.md)).
- **Long documents go in parts.** Every first attempt fits the smallest model's window, so a text
  over 25,000 characters is split at page boundaries, the parts are analysed at the same time, and
  one more call merges their summaries
  ([decision 0005](docs/decisions/0005-requests-sized-for-every-model.md)).

How the output measures up on the test contract and on a 41-page report:
[`docs/quality.md`](docs/quality.md). The error handling can be tried on the live demo with the
**Diagnostyka** panel: [`docs/diagnostics.md`](docs/diagnostics.md).

## Where to read the code

| File                                 | What it holds                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| `src/hooks/useDocumentAnalysis.ts`   | the flow from a dropped file to a result: the states the page shows          |
| `src/lib/pdf/text-layout.ts`         | what the app makes of pdf.js text: lines, running headers, small hidden text |
| `worker/src/index.ts`                | the Worker's guards, in the order a request meets them                       |
| `worker/src/prompt.ts`               | the prompt and the trust boundary around the document                        |
| `worker/src/analyze.ts`              | the chain of models, the checks of an answer, the one retry                  |
| `src/lib/analysis/build-result.ts`   | grounding: each amount, date and name looked up in the document              |
| `shared/money.ts`, `shared/dates.ts` | reading amounts and dates from the document's own words                      |
| `src/lib/analysis/parts.ts`          | splitting a long document and merging the answers of its parts               |

`shared/` holds what the app and the Worker both use: the schemas, the parsers and the detection of
text aimed at an AI. `src/components/` only render; `src/api/` is the only code that calls the
Worker.

## Security

- **The API key** exists only as a Worker secret: not in the code, not in a `VITE_` variable and not
  in git. On every pull request and push to `main`, gitleaks scans every commit of every branch,
  merge commits included, after proving on a planted fake key that it finds one.
- **Other websites are refused.** The Worker compares `Origin` with an exact allowlist before any
  work. A script can send any `Origin`; against scripts, the guards are the limits below.
- **Rate limits,** sized by a test from the largest document the app sends: per visitor, 10
  analyses or merges and 5 OCR pages a minute; 12 requests a minute in total, counted per
  Cloudflare location and spent only on a request about to reach a model. Both AI providers run on
  free allocations that refuse requests past their limit instead of charging, so a script can use a
  day's allocation up but cannot run up a bill.
- **Size limits:** 10 MB per file and 150,000 characters per document in the browser; 30,000
  characters per request in the Worker, with a byte cap on `Content-Length` and while reading.
- **PDF content is data, not instructions.** The document sits in a randomly named tag, page markers
  cannot be forged, and the model reports text addressed to it instead of following it. The browser
  reports text set far smaller than the body, and figures on a line the check recognises as aimed at
  an AI never count as the document's.
- **Output** is validated in the Worker and again in the browser. Nothing is rendered as HTML: no
  `dangerouslySetInnerHTML`, the JSON preview is plain text. Errors carry a code and a request ID,
  never a stack trace; the Worker's own log line holds numbers only, never the text, the file name
  or the IP address.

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

| Name                   | Used by            | Set in                                                            | Secret | Purpose                                     |
| ---------------------- | ------------------ | ----------------------------------------------------------------- | ------ | ------------------------------------------- |
| `VITE_API_URL`         | app, at build time | `.env` locally; repository variable `VITE_API_URL` in Actions     | no     | the Worker's URL; it ends up in the bundle  |
| `GEMINI_API_KEY`       | Worker             | `worker/.dev.vars` locally; `wrangler secret put` in production   | yes    | the Gemini API key                          |
| `ALLOWED_ORIGINS`      | Worker             | `worker/wrangler.jsonc` (`npm run dev:api` sets the local origin) | no     | comma-separated origins allowed to call it  |
| `GEMINI_MODEL`         | Worker             | `worker/wrangler.jsonc`                                           | no     | the primary model                           |
| `GEMINI_BACKUP_MODELS` | Worker             | `worker/wrangler.jsonc`                                           | no     | other Gemini models, asked in order         |
| `FALLBACK_MODEL`       | Worker             | `worker/wrangler.jsonc`                                           | no     | the Workers AI model used when Gemini fails |

**Deploy.** Every push to `main` builds the app and deploys it to GitHub Pages. The Worker: once,
`npx wrangler secret put GEMINI_API_KEY -c worker/wrangler.jsonc`; then `npm run deploy:api`. For
your own copy, set `ALLOWED_ORIGINS` and the KV namespace id in `worker/wrangler.jsonc`.

**Checks:** `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`;
CI runs them on every pull request with commitlint and the gitleaks scan, and all must pass before a
merge. `node e2e/live-check.ts <pdf>` runs the whole flow on the live demo in Chromium at 360 and
1280 px; it is not in CI, because it spends the free AI quota.

## Known limitations

- **Free tiers and the fallback.** 500 requests a day for each Gemini model. When Gemini fails, the
  Workers AI fallback answers more slowly (23–38 s on the test contract, above the 30 s target) and
  finds fewer amounts and dates; the result says it answered.
- **A retry doubles the time.** When the first answer fails a check (an amount the document does not
  state, a summary in another language), the model answers again: about 27–30 s on the test
  contract. The result's `meta.retryReasons` says why.
- **Long documents** are limited to 150,000 characters, six parts. The merged summary sees the parts
  only through their summaries.
- **Scanned pages:** at most five per document, read by Gemini only. A page with fewer than 20
  characters of text is treated as a scan.
- **How many amounts** varies between runs: 26–65 on the test contract, although the prompt asks for
  at most 30. In one earlier run of seven the model listed 22 and left out the advance invoice,
  with no warning. Every listed amount is grounded in the text.
- **Prose and names.** Summary sentences are checked for money and language only, so one can join
  two facts the document keeps apart. Names are checked for presence, not for kind.
- **Money the parser does not read:** a table stated in thousands («w tys. zł») shows its cells as
  written; a minus sign is lost; a quote holding net and gross gives the first figure.
- **Dates:** a numeric date readable both ways (03/12/2026) follows the model's reading in a
  document that is not Polish.
- **Prompt injection:** the text check knows common phrasings, line by line, and hidden text is
  found by its size only, so white or clipped text is not reported as hidden. The prompt and the
  model's own report are the main defence; in every live run the model reported the test contract's
  instruction and did not follow it.
- **Layout:** a line repeated at the top or bottom of every page, the first included, is removed as
  a running header. Reading order follows the order the PDF stores its text in.
- **Page numbers** come from the model and are not checked against the quote.
- **Rate limiting is approximate:** per Cloudflare location and eventually consistent, as is the
  daily counter of «Gemini niedostępne», which the parts of a long document reach at the same time.
- **Password-protected PDFs** are refused. **The history** stays in one browser.

## Decisions and the work

| Record                                                           | Decision                                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [0001](docs/decisions/0001-api-key-in-a-cloudflare-worker.md)    | The AI key lives in a Cloudflare Worker, never in the frontend or git   |
| [0002](docs/decisions/0002-pdf-text-extracted-in-the-browser.md) | The PDF is read in the browser with pdf.js; only its text is sent       |
| [0003](docs/decisions/0003-gemini-with-a-measured-fallback.md)   | Gemini answers, Workers AI stands in; both chosen by measurement        |
| [0004](docs/decisions/0004-trust-nothing-the-model-says.md)      | Nothing the model says is trusted: repair, validate, ground, retry once |
| [0005](docs/decisions/0005-requests-sized-for-every-model.md)    | Every first attempt fits every model; long documents go in parts        |
| [0006](docs/decisions/0006-scanned-pages-read-by-gemini.md)      | Scanned pages are read by Gemini, sent as images                        |
| [0007](docs/decisions/0007-a-second-gemini-model-and-retries.md) | A second Gemini model before the fallback, and retries with jitter      |

The app is a single screen with no routes, so GitHub Pages needs neither a `HashRouter` nor a
`404.html`; the Vite `base` is `/pdf-insight/`.

One branch and pull request per change, Conventional Commits checked in CI, a protected `main`.
Claude Code wrote much of the code under the rules in [`CLAUDE.md`](CLAUDE.md); every change passed
the same checks, and every mistake the AI made is recorded with how it was caught in
[`AI_LOG.md`](AI_LOG.md).
