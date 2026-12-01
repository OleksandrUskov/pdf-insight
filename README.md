# PDF Insight

[![CI](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/OleksandrUskov/pdf-insight/actions/workflows/deploy.yml)

Drop a PDF and get a short summary and the key data from it: who, how much and when. The result can
be downloaded as JSON.

**Live demo: https://oleksandruskov.github.io/pdf-insight/**

A document usually takes 5 to 20 seconds. The 12-page test contract from the brief, with its scanned
page, takes 10 to 20.

**Contents:** [What you get](#what-you-get) · [How it works](#how-it-works) ·
[The brief's requirements](#the-briefs-requirements) · [Where to read the code](#where-to-read-the-code) ·
[Security](#security) · [Run it locally](#run-it-locally) · [Known limitations](#known-limitations) ·
[Decisions](#decisions)

![PDF Insight showing the analysis of the test contract](docs/images/result.png)

## What you get

- A summary of 3 to 5 sentences in the language of the document.
- Key points, the organisations and people named, every amount and every date.
- For each amount and date, the exact words it was read from and the page.
- Warnings about scanned pages, hidden text and instructions aimed at an AI.
- A JSON file in the brief's schema, and the last 10 results saved in your browser.

## How it works

```mermaid
flowchart TD
    upload(["You drop a PDF"]) --> read["The browser reads the text with pdf.js<br/>(the file itself is never uploaded)"]
    read --> scans{"Any scanned pages?"}
    scans -- yes --> ocr["Gemini reads them as images<br/>(up to 5 pages)"]
    scans -- no --> ask
    ocr --> ask["The Worker sends the text to Gemini"]
    ask --> answered{"Did Gemini answer?"}
    answered -- no --> fallback["A second Gemini model,<br/>then Llama on Workers AI"]
    fallback --> checks
    answered -- yes --> checks{"Does the answer pass the checks?"}
    checks -- no --> retry["The model answers once more,<br/>told what was wrong"]
    retry --> second{"Is the second answer valid?"}
    second -- no --> error(["An error message with a retry button"])
    second -- yes --> ground
    checks -- yes --> ground["The browser looks up every amount, date and name<br/>in the document and drops what it cannot find"]
    ground --> result(["Summary, tables and JSON download"])
```

1. **The browser reads the PDF.** Only the text goes on, plus images of scanned pages for OCR.
2. **A Cloudflare Worker holds the API key.** GitHub Pages can only serve files, so the AI is called
   from the Worker and the key never reaches the browser.
3. **Gemini writes the summary and extracts the data.** If it fails, a second Gemini model and then
   Llama on Workers AI take over.
4. **The answer is checked twice.** The Worker validates it and asks again once if it fails. The
   browser then reads every value from the document's own words.

A document over 25,000 characters is split into up to six parts, analysed in parallel and merged.

More detail: [measured quality](docs/quality.md) · [design decisions](docs/decisions/README.md) ·
[trying the error states on the live demo](docs/diagnostics.md)

## The brief's requirements

| ID   | Requirement                                    | Status | Where                                 |
| ---- | ---------------------------------------------- | ------ | ------------------------------------- |
| F-01 | Drag & drop and file picker, PDF only, ≤ 10 MB | ✅     | `UploadZone`, `lib/pdf/check-file.ts` |
| F-02 | Text from PDFs with a text layer               | ✅     | `lib/pdf/` (pdf.js in the browser)    |
| F-03 | 3 to 5 sentences in the document's language    | ✅     | `worker/src/prompt.ts`, `analyze.ts`  |
| F-04 | Data in the brief's schema, validated          | ✅     | `shared/analysis-schema.ts` (Zod)     |
| F-05 | Readable results, JSON preview and download    | ✅     | `ResultView`, `JsonPreview`           |
| F-06 | Loading, error with retry, empty state         | ✅     | `App`, `useDocumentAnalysis`          |
| F-07 | Public demo on GitHub Pages                    | ✅     | `.github/workflows/deploy.yml`        |
| F-08 | Long documents split and merged                | ✅     | `lib/analysis/parts.ts`, `/api/merge` |
| F-09 | History in the browser                         | ✅     | `lib/history.ts`, `HistoryList`       |
| F-10 | OCR for scanned pages                          | ✅     | `lib/pdf/page-image.ts`, `/api/ocr`   |

## Where to read the code

| File                                 | What it does                                               |
| ------------------------------------ | ---------------------------------------------------------- |
| `src/hooks/useDocumentAnalysis.ts`   | Runs the whole flow, from the dropped file to the result   |
| `src/lib/pdf/text-layout.ts`         | Turns pdf.js output into clean page text                   |
| `worker/src/index.ts`                | The Worker's checks, in the order a request meets them     |
| `worker/src/prompt.ts`               | The prompt sent to the model                               |
| `worker/src/analyze.ts`              | Calls the models, checks each answer, retries once         |
| `src/lib/analysis/build-result.ts`   | Looks up every amount, date and name in the document       |
| `shared/money.ts`, `shared/dates.ts` | Read amounts and dates from the document's own words       |
| `src/lib/analysis/parts.ts`          | Splits a long document and merges the answers of its parts |

## Security

- The Gemini key is stored only as a Cloudflare Worker secret. CI scans the whole git history for
  keys on every pull request.
- The Worker refuses requests from other websites and limits how many requests one visitor, and
  everyone together, can send per minute.
- The PDF's text is treated as data. The model is told to report instructions found in it instead
  of following them, and the browser flags text hidden in a tiny font.
- The model's answer is validated in the Worker and again in the browser. The page shows it as
  plain text.
- Before upload, the page says that the text goes to an AI service.

## Run it locally

You need Node 24 and a free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/OleksandrUskov/pdf-insight.git
cd pdf-insight
npm ci
cp .env.example .env                           # VITE_API_URL=http://localhost:8787
cp worker/.dev.vars.example worker/.dev.vars   # put your GEMINI_API_KEY here
npm run dev:api   # the Worker on http://localhost:8787
npm run dev       # the app on http://localhost:5173/pdf-insight/
```

The fallback model runs on Cloudflare, so local development also needs `npx wrangler login`.

| Name                   | Used by            | Set in                                                  | Secret |
| ---------------------- | ------------------ | ------------------------------------------------------- | ------ |
| `VITE_API_URL`         | app, at build time | `.env`; repository variable `VITE_API_URL` in Actions   | no     |
| `GEMINI_API_KEY`       | Worker             | `worker/.dev.vars`; `wrangler secret put` in production | yes    |
| `ALLOWED_ORIGINS`      | Worker             | `worker/wrangler.jsonc`                                 | no     |
| `GEMINI_MODEL`         | Worker             | `worker/wrangler.jsonc`                                 | no     |
| `GEMINI_BACKUP_MODELS` | Worker             | `worker/wrangler.jsonc`                                 | no     |
| `FALLBACK_MODEL`       | Worker             | `worker/wrangler.jsonc`                                 | no     |

**Deploy:** every push to `main` deploys the app to GitHub Pages. The Worker is deployed with
`npm run deploy:api`, after `npx wrangler secret put GEMINI_API_KEY -c worker/wrangler.jsonc`.

**Checks:** `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`.
CI runs them on every pull request. `node e2e/live-check.ts <pdf>` tests the live demo in a browser.

## Known limitations

- Both AI services run on free tiers: 500 requests a day for each Gemini model. The fallback model is
  slower (23 to 38 s on the test contract) and finds less.
- When the first answer fails a check, the model answers twice, which takes about 30 s on the test
  contract. `meta.retryReasons` in the result says why.
- Up to 150,000 characters per document, and up to five scanned pages, read by Gemini only.
- The prompt asks for at most 30 amounts and 25 dates, so that a long price list cannot push the
  answer past the model's 8,192 output tokens. Gemini often lists more, 26 to 65 amounts on the test
  contract, and the app keeps every one it finds in the document; a run can still miss some.
- The summary is checked for money and language only. Names are checked for presence, not type.
- Not read correctly: tables stated in thousands (w tys. zł), negative amounts, and a quote holding
  both a net and a gross amount.
- A numeric date that reads both ways (03/12/2026) follows the model outside Polish documents.
- Hidden text is detected by its size only. The model is the main defence against injected
  instructions; in every live run it reported the test contract's instruction and ignored it.
- A line repeated on every page, the first included, is removed as a header.
- Page numbers come from the model. Rate limits are counted per Cloudflare location.
- Password-protected PDFs are refused. The history stays in one browser.

## Decisions

| Record                                                           | Decision                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------- |
| [0001](docs/decisions/0001-api-key-in-a-cloudflare-worker.md)    | The AI key lives in a Cloudflare Worker               |
| [0002](docs/decisions/0002-pdf-text-extracted-in-the-browser.md) | The PDF is read in the browser; only its text is sent |
| [0003](docs/decisions/0003-gemini-with-a-measured-fallback.md)   | Gemini answers, Workers AI stands in                  |
| [0004](docs/decisions/0004-trust-nothing-the-model-says.md)      | Nothing the model says is trusted                     |
| [0005](docs/decisions/0005-requests-sized-for-every-model.md)    | Every first attempt fits every model                  |
| [0006](docs/decisions/0006-scanned-pages-read-by-gemini.md)      | Scanned pages are read by Gemini as images            |
| [0007](docs/decisions/0007-a-second-gemini-model-and-retries.md) | A second Gemini model before the fallback             |

The work went through one pull request per change, with Conventional Commits and a protected
`main`. Claude Code wrote much of the code under the rules in [`CLAUDE.md`](CLAUDE.md); its
mistakes and how each was caught are in [`AI_LOG.md`](AI_LOG.md).
