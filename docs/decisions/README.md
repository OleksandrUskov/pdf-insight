# Decisions

One short record per decision that the code alone does not explain: the context, what was decided,
the alternatives, and what follows from it. A record is added in the same pull request as the change
it explains. When a decision is replaced, its record stays and points to the one that replaces it.

| Record                                            | Decision                                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| [0001](0001-api-key-in-a-cloudflare-worker.md)    | The AI key lives in a Cloudflare Worker, never in the frontend or git   |
| [0002](0002-pdf-text-extracted-in-the-browser.md) | The PDF is read in the browser with pdf.js; only its text is sent       |
| [0003](0003-gemini-with-a-measured-fallback.md)   | Gemini answers, Workers AI stands in; both chosen by measurement        |
| [0004](0004-trust-nothing-the-model-says.md)      | Nothing the model says is trusted: repair, validate, ground, retry once |
| [0005](0005-requests-sized-for-every-model.md)    | Every request fits every model; long documents go in parts              |
| [0006](0006-scanned-pages-read-by-gemini.md)      | Scanned pages are read by Gemini, sent as images                        |
| [0007](0007-a-second-gemini-model-and-retries.md) | A second Gemini model before the fallback, and retries with jitter      |
