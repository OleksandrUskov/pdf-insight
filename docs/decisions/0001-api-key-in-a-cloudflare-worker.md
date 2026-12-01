# 0001 — The AI key lives in a Cloudflare Worker

- **Status:** accepted, 2026-11-30. Extended by [0005](0005-requests-sized-for-every-model.md)
  (`POST /api/merge`) and [0006](0006-scanned-pages-read-by-gemini.md) (`POST /api/ocr`).
- **Where:** `worker/`, `src/api/analyze-document.ts`, `.github/workflows/deploy.yml`
- **Problem:** The app runs on GitHub Pages, which serves only static files, and anything in a frontend build is public. The AI key needs a place to live.
- **Brief:** «wywołania AI muszą przechodzić przez backend, który przechowuje klucz API» (03); «Klucz API nigdy we frontendzie ani w historii Git», «CORS ograniczony do domeny demo», «Limit żądań» (05); a key in the frontend or in git disqualifies (06).

## Context

GitHub Pages serves static files only, so the app has no server of its own. The brief disqualifies
an API key in the frontend code or anywhere in the git history.

A key cannot be hidden in the frontend build either. Vite inlines every `VITE_` variable into the
JavaScript bundle as plain text: a value passed at build time shows up verbatim in
`dist/assets/index-*.js`, which anyone can download from the demo. Storing the key in GitHub Secrets
and passing it to the Pages build would publish it the same way. The key has to stay on a server
that the browser calls.

## Decision

A Cloudflare Worker is the backend. It exposes one endpoint, `POST /api/analyze`, and it holds the
Gemini API key as a Worker secret, set once with `wrangler secret put`. The key is in no file of the
repository. The app knows only the Worker's public URL, `VITE_API_URL`. That URL is not a secret,
so the deploy workflow reads it from a repository variable.

Why Workers rather than the other backends the brief lists:

- The free plan needs no payment card and has no cold start. It allows 100,000 requests a day, far
  more than a demo needs over the 14 days it must stay up.
- Workers AI is a binding in the same account, which gives a fallback model that needs no key at
  all (see [0003](0003-gemini-with-a-measured-fallback.md)).
- Rate limiting is a built-in binding, configured in `wrangler.jsonc`, with no extra service.
- Supabase's free projects pause after a week without activity, a risk for a demo that has to keep
  working for two weeks. A self-hosted server would need paid hosting and upkeep.

## Consequences

- The Worker is the security boundary. It checks the `Origin` header against an exact allowlist
  before doing any work, rate-limits each IP and all traffic together, limits the body size,
  validates the request with Zod and answers errors with a code only.
- On the free plan a Worker gets 10 ms of CPU time per request; time spent waiting for the model
  does not count. Heavy post-processing therefore runs in the browser
  ([0004](0004-trust-nothing-the-model-says.md)).
- The Worker is deployed with `npm run deploy:api`; the Pages deploy does not touch it.
