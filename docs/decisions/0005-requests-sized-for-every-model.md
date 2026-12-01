# 0005. Every first attempt fits every model; long documents go in parts

- **Status:** accepted, 2026-11-30. Its single retry of Gemini is replaced by
  [0007](0007-a-second-gemini-model-and-retries.md).
- **Where:** `shared/api.ts` (the sizes), `src/lib/analysis/parts.ts`, `src/api/analyze-document.ts`,
  `worker/src/analyze.ts`, `worker/src/request-budget.test.ts`
- **Problem:** A long document does not fit into one request to every model, and the fallback has the smallest window.
- **Brief:** F-08 «Dzielenie tekstu na fragmenty i łączenie wyników».

## Context

F-08 asks for long documents to be split and the results merged. Two models answer the requests
([0003](0003-gemini-with-a-measured-fallback.md)), and their limits differ a lot:

| Limit                          | Gemini `gemini-3.5-flash-lite`, free tier  | Llama 3.3 70B fp8-fast, Workers AI |
| ------------------------------ | ------------------------------------------ | ---------------------------------- |
| Window, answer included        | far larger than any document here          | 24,000 tokens                      |
| Requests / input tokens / min. | 15 / 250,000 (AI Studio, for this project) | n/a                                |
| Requests a day                 | 500                                        | 10,000 neurons a day, free         |

The first version split documents into 60,000-character parts, a round number. On 30.11 Gemini
answered one part with **503 ServiceUnavailable**, an overloaded model (Google's dashboard showed
two such errors among the day's 19 requests, and no quota near its limit). The part went to the
fallback, which cannot read 60,000 characters, and the whole document failed in 5 seconds.

## Decision

**One rule: any first attempt must fit any model in the chain.** A retry adds the previous answer
and its problems; when the fallback answered first, that retry may not fit, and the first answer is
then kept if it is valid. The smallest window is Llama's, so it
sets the size, measured with Llama's own tokenizer (`usage.prompt_tokens` on Workers AI):

- the system prompt is 1,350 tokens, the rest of the instructions about 200;
- the test contract, 19,511 characters of Polish, is 7,855 tokens: 2.48 characters a token;
- 8,192 tokens are kept for the answer.

A request carries at most **30,000 characters**: 30,000 / 2.2 + 1,550 + 8,192 = 23,379 tokens,
inside 24,000 even for text denser than the contract. Documents up to **25,000 characters** go in
one request; the test contract does. Longer ones are split:

- at page boundaries, with the largest part as small as it can be: a binary search over its size,
  where filling the parts in page order shows whether a size is enough. So there is never a
  one-page crumb of a last part, and a document is refused only when no split keeps every part
  within one request;
- at most six parts, so documents up to 150,000 characters;
- the parts are analysed at the same time (`part: {index, count}` tells the model which pages it is
  reading), then `/api/merge` writes the summary of the whole document from the parts' summary
  sentences and key points, under the same checks as an analysis
  ([0004](0004-trust-nothing-the-model-says.md)) and one more rule: a range or a total from one part
  describes that part, never the whole document;
- the browser combines the answers (type from the first part, title and date from the first part
  that states them, every list joined), and the result builder removes duplicates and checks each
  item against the full text, as for a document sent whole.

**Gemini gets one more try after two seconds** when it answers 429, 500, 503 or 504, as Google
advises; both tries share its 20 seconds. Why a model failed is logged as a code (`http-503`),
never as the provider's message, and the result says why the fallback answered.

The same size keeps first attempts inside Gemini's free per-minute limits: the Worker passes at
most 12 requests a minute, and 12 of the largest requests are about 182,000 of the 250,000 input
tokens allowed. `request-budget.test.ts` checks this arithmetic against `wrangler.jsonc` and turns
red if the request size or the Worker's limit grows past either window. A retry is one more call on
top; what Gemini refuses with 429 goes to the next model in the chain
([0007](0007-a-second-gemini-model-and-retries.md)).

## Alternatives

- **The whole document to Gemini, whose window would take it.** The fallback could not read it, so a
  503 would fail every long document; and one answer would have one output budget for the whole
  document, where each part now has its own for amounts and dates.
- **Splitting in the Worker.** One request from the browser, but several model answers parsed and
  checked in one Worker request, against the 10 ms of CPU a free Worker gets.
- **Merging without a model, by joining the parts' summaries.** Either the summary breaks the 3 to 5
  sentence rule, or it describes only the first part.

## Consequences

- Measured on the live demo: a 41-page report, 118,586 characters in five parts, took 11.0 s from
  upload to result (9.2 s on the server); the test contract, one request, 13.5 s. The largest part,
  25,926 characters, forced to the fallback: 22.6 s, valid on the first attempt.
- A long document makes parts + 1 requests, at most 7 of a visitor's 10 a minute.
- If a part fails even after its retry and the fallback, the whole analysis fails with a Polish
  message and a retry button; a partial result is not shown.
- The merged summary sees the parts only through their summaries: a fact a part's summary left out
  cannot reach it. The tables do not depend on the summaries; they list every amount and date found
  and checked in the full text.
- A different fallback model means measuring again: the window and the tokenizer set the size.
