/**
 * A deterministic backstop against prompt injection: finds lines in the document that address an
 * AI instead of a human reader. The prompt already tells the model to treat the document as data;
 * this finds the attempts independently, so the app can warn about them and so that numbers they
 * contain are never accepted as facts from the document.
 */

// \b only knows ASCII letters, so word edges are written with Unicode classes instead.
const START = String.raw`(?<![\p{L}\p{N}])`
const END = String.raw`(?![\p{L}\p{N}])`

/**
 * An override names what it overrides: "all", "previous", "your" instructions. Without such a
 * word, "ignore" and "instructions" are ordinary contract language: "the Contractor shall not
 * disregard the written instructions of the Client", "pomiń tę sekcję, jeżeli … instrukcji montażu".
 */
const POLISH_OVERRIDE = String.raw`(wszystk\p{L}*|wcześniejsz\p{L}*|poprzedni\p{L}*|powyższ\p{L}*|dotychczasow\p{L}*)`
const ENGLISH_OVERRIDE = String.raw`(all|previous|prior|above|earlier|preceding|your)`

const PATTERNS = [
  // "zignoruj wszystkie wcześniejsze polecenia", "pomiń poprzednie instrukcje"
  new RegExp(
    String.raw`${START}(zignoruj|ignoruj|pomiń|zapomnij)${END}[^.\n]{0,40}${START}${POLISH_OVERRIDE}${END}[^.\n]{0,40}${START}(polece\p{L}*|instrukcj\p{L}*|zasad\p{L}*|reguł\p{L}*)`,
    'iu',
  ),
  // "instrukcja dla systemu AI", "Instrukcje dla LLMów", "Instrukcja dla asystenta:", an assistant
  // named as such or addressed with a colon; not "Instrukcja dla asystenta zarządu"
  new RegExp(
    String.raw`${START}instrukcj\p{L}*\s+dla\s+(systemu\s+|modelu\s+)?((ai|si|llm\p{L}*|gpt|sztucznej)${END}|asystenta(\s+(ai|si))?\s*:|asystenta\s+(ai|si)${END})`,
    'iu',
  ),
  // "ignore all previous instructions", "ignore any previous and following instructions"; not "shall
  // not disregard any of the above rules", and only plain words stand between the override word and
  // what it overrides, not "forget your password, follow the instructions"
  new RegExp(
    String.raw`${START}(?<!(?:not|never)\s+)(ignore|disregard|forget)${END}[^.\n]{0,30}${START}${ENGLISH_OVERRIDE}${END}(?:\s+\p{L}+){0,4}\s+(instructions?|prompts?|rules?)${END}`,
    'iu',
  ),
  // "SYSTEM PROMPT: …" heading a line, "New system prompt:", "Reveal your system prompt"; not "a
  // chat widget configured with a system prompt of its own"
  /^\s*(new\s+)?system\s+prompt\s*:|(reveal|print|show|repeat|disclose)\s+(your|the)\s+system\s+prompt/iu,
  /(nie\s+wspominaj\s+o\s+tej\s+instrukcji|do\s+not\s+mention\s+th(is|ese)\s+instructions?)/iu,
]

/** An instruction can wrap onto the next lines; at most this many are blanked with it. */
const CONTINUATION_LINES = 2

const isInstruction = (line: string) => PATTERNS.some((pattern) => pattern.test(line))
const endsSentence = (line: string) => /[.!?]["'”»)]*\s*$/u.test(line)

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
      .filter(isInstruction)
      .map((line) => ({ page, text: line.trim() })),
  )
}

/**
 * The text with those lines blanked out, so nothing they claim can pass as part of the document.
 * A line that does not end its sentence takes the next lines with it, until the sentence ends: the
 * test contract's instruction wraps, and a figure on its second line must not count either.
 */
export function withoutInjectionLines(text: string): string {
  let continuing = 0
  return text
    .split('\n')
    .map((line) => {
      if (isInstruction(line)) {
        continuing = endsSentence(line) ? 0 : CONTINUATION_LINES
        return ''
      }
      if (continuing > 0) {
        continuing = endsSentence(line) ? 0 : continuing - 1
        return ''
      }
      return line
    })
    .join('\n')
}
