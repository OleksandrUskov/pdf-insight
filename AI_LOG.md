# AI_LOG

How AI was used to build PDF Insight: the tools, the prompts that shaped the work, and the places
where the AI was wrong and how that was caught. Entries are added while the work happens, in the
same pull requests as the code they describe.

## Tools

- **Claude Code** (model: Claude Opus 5.5) in the terminal: planning, writing code, running the
  checks, git and GitHub CLI. Every change went through the same gates as hand-written code: lint,
  format check, typecheck, tests, build, and CI on the pull request.
- **Claude Code workflows** for research: five parallel research lanes (LLM providers and their free
  tiers, the Cloudflare Worker, the frontend and pdf.js, what reviewers look for, output quality and
  prompt injection), plus independent agents that re-checked the facts the build depends on. Versions
  and APIs from that research were confirmed against npm and GitHub before use.
- **`CLAUDE.md`** in the repository root: the rules the agent works by, updated together with the
  code.
- **People**: my brother, an iOS engineer, questioned the plan; his questions are among the prompts
  below.

## Key prompts

Translated from Russian; trimmed, not reworded.

1. **The brief, and how to approach it.** "First, decide whether my Claude Code memory setup should
   go into this repository at all, fully or partly. Second, and most important: how to do this task
   perfectly. Research what reviewers will look at — the initial commit and the commit flow, no
   co-authored-by, meaningful commits and comments, branches and pull requests instead of everything
   on master, the folder structure, readable code and good names."
   → The repository gets the method (this `CLAUDE.md`, `docs/decisions/`), not personal tooling;
   one branch and one pull request per change, with CI and commit-message checks on every pull
   request.
2. **"What is a worker and why is it there? Why call an LLM at all — shouldn't the API call just be
   in the .env file?"** (my brother's question)
   → The answer became the first architecture decision: everything in a Vite `.env` with the
   `VITE_` prefix is inlined into the public JavaScript bundle, so the key can only live in a backend.
   `.env` holds just the Worker's public URL.
3. **"Validate the JSON, with checks and attempts to repair it into valid JSON. And a debug tool — a
   button that simulates errors."**
   → A repair step before validation, one retry with the validation errors, and a diagnostics panel
   that triggers each failure on demand.

4. **"Splitting into parts sounds like a crutch. Isn't there a more refined solution? If you were the
   reviewer of this task, which solution would you rate higher, and why?"** (after a long document
   failed on the live demo)
   → The question changed the fix. Splitting stayed, because the brief asks for it and each part gets
   its own output budget, but the round part size went: every request is now sized for the smallest
   model in the chain, measured with that model's own tokenizer, and a test checks the arithmetic
   (decision 0005). Before any fix, Google's dashboard was read instead of guessing at the cause.

## Where the AI was wrong, and how it was caught

| What the AI did                                                                                                                                                                                                              | How it was caught                                                                                                                                                                          | Fix                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planned the usual ESLint setup on top of the Vite template, which now ships TypeScript 7 and oxlint                                                                                                                          | Checked typescript-eslint's peer range on npm before installing: it supports TypeScript below 6.1                                                                                          | TypeScript pinned to `~6.0`; oxlint replaced by ESLint + Prettier, as the brief requires (`142a51d`)                                                                 |
| Installed ESLint 9 to keep `eslint-plugin-jsx-a11y`, whose peer range stops at ESLint 9                                                                                                                                      | `npm install` printed that ESLint 9 is no longer supported; the plugin has not had a release since 2024                                                                                    | ESLint 10 with `eslint-plugin-jsx-a11y-x`, the maintained es-tooling fork (`8274fb0`)                                                                                |
| Chose jsdom for component tests                                                                                                                                                                                              | npm warned that jsdom 30+ requires Node 24.15 or newer                                                                                                                                     | happy-dom, which runs on any Node from 20 (`906ad3b`)                                                                                                                |
| Wrote `z.number().finite()` out of Zod 3 habit                                                                                                                                                                               | Type-aware ESLint (`@typescript-eslint/no-deprecated`): in Zod 4 it is a deprecated no-op, numbers reject Infinity already                                                                 | Removed, and confirmed that Zod 4 rejects `Infinity` and `NaN` on its own                                                                                            |
| Released the parsed PDF with `pdf.destroy()`, the API of older pdf.js versions                                                                                                                                               | Ran the extraction code on the provided test contract before writing the app around it: pdf.js 6 threw `not a function`                                                                    | The document is released through its loading task; recorded in `CLAUDE.md`                                                                                           |
| Took the research's pick, Gemma 4 26B on Workers AI, as the fallback model                                                                                                                                                   | Ran the real test contract through the local Worker: 108 s, far over the 30 s budget, so the fallback could never finish                                                                   | Llama 3.3 70B fp8-fast: 23 s, schema-valid on the first attempt, the planted instruction reported and not followed                                                   |
| Expected two repairs where the parser makes one, and wrote a commit subject starting with "API"                                                                                                                              | The analyze test failed on the wrong expectation; commitlint refused the subject case                                                                                                      | Test expectation corrected (cutting the fence drops the sentence after it too); subject reworded                                                                     |
| Laid the page out as a CSS grid with a plain `1fr` column                                                                                                                                                                    | The end-to-end browser run at 390 px measured the page 2760 px wide: the long lines of the JSON preview stretched the column                                                               | `minmax(0, 1fr)`; the same run now measures 390 px                                                                                                                   |
| Gave the whole request a 27 s deadline, fallback included                                                                                                                                                                    | The same run, repeated, got a timeout: the fallback model took 23 s once and over 27 s the next time                                                                                       | The 30 s budget is kept for Gemini; when Gemini is down the request may take up to 50 s, because a late result beats an error (37.6 s measured)                      |
| Assumed the free Gemini quota was used up when a long document failed on the live demo                                                                                                                                       | The owner opened Google's dashboard: 19 of 500 requests that day, peak 39,000 of 250,000 tokens a minute, and two errors, both 503 ServiceUnavailable                                      | Gemini gets one more try after 2 s on 429/500/503/504; the Worker now logs why each model failed as a code (`http-503`), so the next diagnosis needs no guess        |
| Split long documents into 60,000-character parts without checking the fallback model's window, and tested them only while Gemini was up                                                                                      | A 503 sent one part to Llama, whose window is 24,000 tokens: the whole document failed in 5 s                                                                                              | Request size measured with Llama's tokenizer: at most 30,000 characters, parts of 25,000; the largest part of the test report now passes through Llama in 22.6 s     |
| Split pages greedily at a target size                                                                                                                                                                                        | A unit test with eleven equal pages: 5 + 5 + 1, a request for a single page                                                                                                                | Each page goes to the part its middle falls into                                                                                                                     |
| Let the merged summary present one part's budget range as the whole report's                                                                                                                                                 | Reading the live result for the 41-page report: "budgets from 43 mln zł", while the smallest is 4.5 mln                                                                                    | A merge rule: a part's ranges and totals describe only that part                                                                                                     |
| Wrote a test helper class with TypeScript parameter properties                                                                                                                                                               | `tsc` refused them: the project enables `erasableSyntaxOnly`                                                                                                                               | Plain fields assigned in the constructor                                                                                                                             |
| Proposed to protect Workers AI from the «Gemini niedostępne» button with one more minute limit, 2 runs a minute per IP                                                                                                       | The owner asked whether the decision had been checked through a reviewer's eyes. It had not: the allocation it protects is daily, and at 2 a minute one visitor still spends it in minutes | A daily cap for all visitors together: 5 runs a day, counted in Workers KV; a counter that cannot be read does not let the run through                               |
| Wrote one-letter names in one-line callbacks and helpers (`p`, `k`, `s`, `i`, `n`): 37 in 12 files, although I had asked for readable names in the first prompt; the rule had never been written into `CLAUDE.md` or a check | I noticed them reading the code                                                                                                                                                            | Each one renamed for what it holds. ESLint now refuses a one-letter name outside a sort comparator, a test proves the rule both ways, and the rule is in `CLAUDE.md` |

## How AI output is verified here

- Nothing is merged with a red check: lint, format, typecheck, tests and build run locally before each
  commit and again in CI on the pull request.
- A new test is trusted only after it has been seen failing: the code is broken on purpose, the test
  goes red, the code is restored. The schema tests were checked against four such broken schemas.
- Versions, config keys and API shapes the AI proposes are checked against npm, the GitHub releases
  or the official docs before they are used.
