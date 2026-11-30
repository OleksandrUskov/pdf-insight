# Diagnostics: simulating failures

The panel **Diagnostyka dla sprawdzających** at the bottom of the live demo checks the error
handling without breaking your own connection. Once a PDF has been read, each button analyses the
same text again with one fault switched on, and the panel shows which model answered, the number of
attempts, the JSON repairs and the server time, or the error code.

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

«Dwie błędne odpowiedzi» shows the brief's rule live: one retry, then an error message with a
button to try again.

The Worker's faults change what happens to a real answer of the real model; none of them invents a
result. They travel as the optional `simulate` field of the request, which the Worker validates
like the rest of it.

«Gemini niedostępne» sends its request straight to Workers AI, whose free allocation is small and
daily, so the Worker takes at most 5 such requests a day for all visitors together, counted in
Workers KV. It counts requests, not documents, and the parts of a long document reach the counter
at the same time, so try it on a document sent whole (up to 25,000 characters). Past the limit the
answer is `429 SIMULATION_LIMIT` with a Polish message; the other faults have no daily limit.
