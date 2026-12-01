import { describe, expect, it } from 'vitest'
import { proseInOtherLanguage } from './prose-language'

describe('proseInOtherLanguage', () => {
  it('finds an English summary of a document the answer says is Polish', () => {
    expect(
      proseInOtherLanguage(
        [
          'Nordwave Logistics sp. z o.o. and Kwadrat Software S.A. concluded a framework agreement on March 12, 2026.',
          'The implementation budget is set at a maximum of 250,000.00 PLN net.',
          'The number of users was increased to 135 by Annex No. 1.',
        ],
        'pl',
      ),
    ).toBe('en')
  })

  it('accepts a Polish summary that quotes English names and terms', () => {
    expect(
      proseInOtherLanguage(
        [
          'Nordwave Logistics sp. z o.o. i Kwadrat Software S.A. zawarły 12 marca 2026 r. umowę ramową o wdrożenie systemu CRM.',
          'Załącznik nr 4 zawiera „Executive summary” w języku angielskim.',
          'Abonament wynosi 13 100,00 PLN netto od 1 kwietnia 2027 r.',
        ],
        'pl',
      ),
    ).toBeNull()
  })

  it('finds a Polish summary of a document the answer says is English', () => {
    expect(
      proseInOtherLanguage(
        ['Umowa została zawarta w Gdańsku i jest ważna przez 24 miesiące.'],
        'en',
      ),
    ).toBe('pl')
  })

  it('does not judge a language it does not know', () => {
    expect(proseInOtherLanguage(['The agreement is signed by both parties.'], 'de')).toBeNull()
  })

  it('takes a language code that names a property of every object for an unknown language', () => {
    for (const code of ['constructor', '__proto__', 'toString']) {
      expect(proseInOtherLanguage(['The agreement is signed by both parties.'], code)).toBeNull()
    }
  })

  it('leaves titles in quotation marks out: a Polish programme of English talks is Polish', () => {
    expect(
      proseInOtherLanguage(
        [
          'Dokument to program konferencji „The Future of Work 2026”, która odbędzie się 14 maja 2026 r.',
          'Program obejmuje wystąpienia „Leadership in the Age of AI”, „The State of the Cloud in Europe” oraz „Data as a Product”.',
          'Udział w konferencji kosztuje 1 200,00 zł netto za osobę.',
        ],
        'pl',
      ),
    ).toBeNull()
  })
})
