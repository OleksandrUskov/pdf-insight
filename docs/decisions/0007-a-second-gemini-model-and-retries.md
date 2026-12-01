# 0007. A second Gemini model before the fallback, and retries with jitter

- **Status:** accepted, 2026-11-30. Replaces the single retry of
  [0005](0005-requests-sized-for-every-model.md), and puts a second Gemini model between the two
  providers of [0003](0003-gemini-with-a-measured-fallback.md).
- **Where:** `worker/src/analyze.ts` (`generate`, `askWithRetries`, `retryDelay`),
  `worker/src/providers.ts` (`retryAfterMs`), `worker/wrangler.jsonc` (`GEMINI_BACKUP_MODELS`)
- **Problem:** Gemini sometimes answers 503 when overloaded, and the fallback model is too slow for the 30-second target.
- **Brief:** the Definition of Done «w mniej niż 30 sekund»; «Demo musi działać min. 14 dni» (06).

## Context

Gemini sometimes answers **503 ServiceUnavailable**: the model is overloaded, the quota is not the
cause. Google's dashboard showed two such errors among the day's first 19 requests on 30.11. Each
one sent the request to Llama on Workers AI, which answers in 23 to 38 s instead of about 13, lists
fewer amounts and dates, and has a small daily allocation. One retry after a fixed 2 s
([0005](0005-requests-sized-for-every-model.md)) helped only when the overload passed within those
2 s.

The free tier of this project, as AI Studio showed it on 30.11:

| Model                             | Requests a minute | Input tokens a minute | Requests a day |
| --------------------------------- | ----------------- | --------------------- | -------------- |
| `gemini-3.5-flash-lite` (primary) | 15                | 250,000               | 500            |
| `gemini-3.1-flash-lite`           | 15                | 250,000               | 500            |
| Gemini 3.8 Flash                  | 5                 | 250,000               | 20             |
| Gemma 4 26B                       | 30                | 16,000                | 14,400         |

## Decision

**A chain of three models:** `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then Llama 3.3
70B on Workers AI. A model that gives no answer (an HTTP error, a timeout) hands the same request to
the next one. An answer with bad content does not: the retry with the list of problems handles that
([0004](0004-trust-nothing-the-model-says.md)).

**Retries, for each Gemini model:**

- after 429, 500, 503 or 504, at most two retries;
- exponential backoff with full jitter: a random pause of up to 1 s, then of up to 2 s, so the
  parts of a long document, sent at the same time, do not retry in step;
- when Google says how long to wait (a `Retry-After` header, or `RetryInfo` in the error body), that
  pause is used if it fits the model's time; if it does not, the chain moves on at once;
- a retry is made only when at least 5 s would be left for it.

**Time:** the primary model gets 20 s and each backup 15 s, retries included; the whole request
gets 50 s, and the browser waits 60.

**Why 3.1 Flash Lite.** It is the only other model with the primary's free limits, so it can carry
all the traffic while the primary is down. On the test contract: 11.2 s, valid on the first
attempt, with the same content. Gemini 3.8 Flash did not answer the contract within its 15 s, and its
free tier allows 20 requests a day. Gemma 4 26B reads 16,000 input tokens a minute, about one
request. The backups are a comma-separated variable, so a model can be added or replaced without a
change to the code.

**What is recorded:** the Worker logs why each model failed, as a code (`http-503`, `timeout`),
also when a later model answered, and its response carries the same codes (`meta.failures`). The
result says why the fallback answered (`meta.fallbackReason`). The diagnostics panel can take the
first model away (`primary-down`) or both Gemini models (`gemini-down`, at most 5 requests a day,
because each one spends the fallback's daily allocation).

## Alternatives

- **One retry after a fixed 2 s**, the previous decision. An overload longer than 2 s went to the
  fallback, and a fixed pause makes requests sent together retry together.
- **Retrying one model until the deadline.** A request could spend its 50 s on one overloaded model
  and have no time left for another.
- **The fallback right after the first failure.** A slower and sparser answer, for a failure that a
  second try or a second model usually absorbs.
- **A paid tier.** The brief asks for free limits.

## Consequences

- An overload of the primary model now costs a pause of at most 3 s and one more call, or a switch
  to the second model (11.2 s on the contract), instead of the 23 to 38 s of the fallback.
- Both Gemini models answered 503 together once on 30.11, so the fallback stays in the chain.
- OCR uses the same Gemini chain, without the fallback ([0006](0006-scanned-pages-read-by-gemini.md)).
- The Worker passes up to 12 requests a minute to whichever model is answering, so a new backup
  must allow at least that on its free tier.
