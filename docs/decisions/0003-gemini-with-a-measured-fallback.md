# 0003. Gemini answers, Workers AI stands in, both chosen by measurement

- **Status:** accepted, 2026-11-30. Extended by
  [0007](0007-a-second-gemini-model-and-retries.md): a second Gemini model is asked before the
  fallback.
- **Where:** `worker/src/providers.ts`, `worker/src/analyze.ts`, `worker/wrangler.jsonc`
- **Problem:** The app needs a free AI model that answers in under 30 seconds, and a plan for when it does not answer.
- **Brief:** the Definition of Done «w mniej niż 30 sekund widzi podsumowanie i dane»; «Wystarczą darmowe limity API», «Demo musi działać min. 14 dni» (06).

## Context

The brief asks for a result in under 30 seconds, on free API limits, from a demo that keeps working
for at least 14 days while strangers use it. A model's spec sheet does not say how long it takes on
a real 12-page Polish contract, so each candidate was run on the test contract through the Worker.

## Decision

**Primary: Google Gemini, `gemini-3.5-flash-lite`**, called over REST from the Worker with
structured output. The response schema is generated from the same Zod schema the answer is
validated with, so the two cannot drift apart. Measured on the test contract from the deployed
Worker: 13.8 s and a valid answer on the first attempt. The same run in a browser, from upload to
the rendered result: 14.0 to 14.5 s.

**Fallback: Workers AI, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`**, through the Worker's `AI`
binding, which needs no key. It answers when Gemini does not: an HTTP error, an exhausted quota, or
no answer within 20 seconds. An answer with bad content is not a reason to switch providers; the
retry handles that ([0004](0004-trust-nothing-the-model-says.md)).

| Candidate fallback                           | Test contract | Verdict                                                                            |
| -------------------------------------------- | ------------- | ---------------------------------------------------------------------------------- |
| Gemma 4 26B (the first pick of the research) | 108 s         | rejected: the request would always time out first                                  |
| Llama 3.3 70B fp8-fast                       | 23 s          | chosen: valid on the first attempt, names in the nominative, the injection ignored |

The Worker caps traffic below Gemini's free per-minute limit: 12 requests a minute for everyone
together. One IP address may send 10 analyses or merges and 5 scanned pages a minute, enough for the
largest document the app sends; generous on purpose, because reviewers may share one office
address.

## Consequences

- When Gemini answers, the test contract takes 10 to 16 seconds from upload to result (six live runs on
  1 December 2026). A second answer, after the first failed a check of
  [0004](0004-trust-nothing-the-model-says.md), doubles that to about 27 to 30 seconds.
- When the fallback answers, the result is slower and sparser. On the test contract it took between
  23 and 38 seconds across runs and listed 3 amounts and 2 dates, where Gemini listed 61 amounts and
  34 dates. The request may then take up to 50 seconds, because a late result is better than an
  error. The client waits 60 seconds.
- Every result records which provider and model produced it (`meta.provider`, `meta.model`), so a
  weaker answer can be traced to the fallback.
- The models are Worker variables in `wrangler.jsonc`, so either can be replaced without touching
  the code.
