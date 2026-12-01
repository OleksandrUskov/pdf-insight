import { fold } from '../../shared/text'

/**
 * Short words that tell Polish prose from English prose. The summary must be written in the
 * document's language (F-03); on the test contract its English executive summary once pulled the
 * whole summary into English while the answer still said "pl". Only the two languages the app is
 * built for are known here. Words both languages use ("to", "on", "by", "do", "a") are left out.
 */
const FUNCTION_WORDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'pl',
    new Set([
      'i',
      'w',
      'z',
      'na',
      'od',
      'sie',
      'jest',
      'oraz',
      'ze',
      'nie',
      'dla',
      'przez',
      'po',
      'za',
      'wynosi',
      'roku',
      'dnia',
      'lub',
      'jako',
      'przy',
    ]),
  ],
  [
    'en',
    new Set([
      'the',
      'and',
      'of',
      'is',
      'are',
      'was',
      'with',
      'for',
      'from',
      'in',
      'at',
      'as',
      'an',
      'which',
      'this',
      'that',
      'be',
      'has',
      'have',
      'will',
      'its',
    ]),
  ],
])

/** Text in quotation marks: titles and names, whose words do not show the language of the prose. */
const QUOTED = /„[^”“"\n]*[”“"]|“[^”\n]*”|"[^"\n]*"|«[^»\n]*»/gu

/**
 * The other known language the sentences are written in, when they clearly are: at least three of
 * its short words and twice as many as of the declared language's, outside quotation marks. Null
 * when they are written in the declared language, or the declared language is not one the app knows.
 */
export function proseInOtherLanguage(
  sentences: readonly string[],
  declared: string,
): string | null {
  const own = FUNCTION_WORDS.get(declared)
  if (!own) return null
  const words = fold(sentences.join(' ').replace(QUOTED, ' ')).match(/\p{L}+/gu) ?? []
  const count = (known: ReadonlySet<string>) => words.filter((word) => known.has(word)).length
  const ownCount = count(own)
  for (const [language, known] of FUNCTION_WORDS) {
    const otherCount = language === declared ? 0 : count(known)
    if (otherCount >= 3 && otherCount >= 2 * ownCount) return language
  }
  return null
}
