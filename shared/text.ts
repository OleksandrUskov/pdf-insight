/** Text helpers shared by the Worker and the app. No DOM and no Workers APIs, so both can use them. */

/** Turns every run of whitespace (line breaks, non-breaking spaces) into one space. */
export function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * A form for comparing text regardless of case, accents and line breaks: "Dąbrowski" and
 * "DABROWSKI" fold to the same string. NFD does not split "ł", so it is mapped by hand.
 */
export function fold(text: string): string {
  return collapseSpaces(text)
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
}

/** `fold` without any spaces: a quote matches even when the PDF broke it across lines. */
export function squash(text: string): string {
  return fold(text).replace(/\s/g, '')
}
