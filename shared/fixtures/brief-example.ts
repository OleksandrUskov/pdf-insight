import type { Analysis } from '../analysis-schema'

/**
 * The example result from section 04 of the brief, with the key points filled up to the minimum
 * of 3. Tests start from it; it is never imported by the app or the Worker.
 */
export const briefExample: Analysis = {
  document: {
    fileName: 'umowa.pdf',
    pages: 4,
    language: 'pl',
    type: 'umowa',
    title: 'Umowa serwisowa',
    date: '2026-09-01',
  },
  summary: 'Umowa określa zasady świadczenia usług serwisowych.',
  keyPoints: [
    'Okres umowy 12 mies.',
    'Wynagrodzenie 12 500 PLN',
    'Termin płatności 1 października',
  ],
  entities: {
    organizations: ['Przykład sp. z o.o.'],
    people: [],
  },
  amounts: [{ value: 12500.0, currency: 'PLN', context: 'wynagrodzenie' }],
  dates: [{ date: '2026-10-01', context: 'termin płatności' }],
  keywords: ['serwis', 'SLA'],
}
