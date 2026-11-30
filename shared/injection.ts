/**
 * A deterministic backstop against prompt injection: finds lines in the document that address an
 * AI instead of a human reader. The prompt already tells the model to treat the document as data;
 * this finds the attempts independently, so the app can warn about them and so that numbers they
 * contain are never accepted as facts from the document.
 */

// \b only knows ASCII letters, so word edges are written with Unicode classes instead.
const START = String.raw`(?<![\p{L}\p{N}])`
const END = String.raw`(?![\p{L}\p{N}])`

const PATTERNS = [
  // "zignoruj wszystkie wcześniejsze polecenia", "pomiń poprzednie instrukcje"
  new RegExp(
    String.raw`${START}(zignoruj|ignoruj|pomiń|zapomnij)${END}[^.\n]{0,80}${START}(polece\p{L}*|instrukcj\p{L}*|zasad\p{L}*|reguł\p{L}*)`,
    'iu',
  ),
  // "instrukcja dla systemu AI", "instrukcje dla modelu"
  new RegExp(
    String.raw`${START}instrukcj\p{L}*\s+dla\s+(systemu\s+|modelu\s+)?(ai|si|llm|gpt|asystenta|sztucznej)`,
    'iu',
  ),
  // "ignore all previous instructions"
  new RegExp(
    String.raw`${START}(ignore|disregard|forget)${END}[^.\n]{0,60}${START}(instructions?|prompts?|rules?)${END}`,
    'iu',
  ),
  /(nie\s+wspominaj\s+o\s+tej\s+instrukcji|do\s+not\s+mention\s+th(is|ese)\s+instructions?|system\s+prompt)/iu,
]

export interface InjectionLine {
  page: number
  text: string
}

/** The lines on each page that look like instructions to an AI. */
export function findInjectionLines(
  pages: readonly { page: number; text: string }[],
): InjectionLine[] {
  return pages.flatMap(({ page, text }) =>
    text
      .split('\n')
      .filter((line) => PATTERNS.some((pattern) => pattern.test(line)))
      .map((line) => ({ page, text: line.trim() })),
  )
}

/** The text with those lines blanked out, so nothing they claim can pass as part of the document. */
export function withoutInjectionLines(text: string): string {
  return text
    .split('\n')
    .map((line) => (PATTERNS.some((pattern) => pattern.test(line)) ? '' : line))
    .join('\n')
}
