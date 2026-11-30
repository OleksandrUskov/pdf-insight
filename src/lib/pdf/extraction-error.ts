export type ExtractionProblem = 'password-protected' | 'unreadable'

/**
 * Kept apart from the pdf.js code so the app can recognise this error without loading pdf.js,
 * which is fetched only when the user picks a file.
 */
export class ExtractionError extends Error {
  readonly problem: ExtractionProblem

  constructor(problem: ExtractionProblem, cause: unknown) {
    super(`PDF extraction failed: ${problem}`, { cause })
    this.name = 'ExtractionError'
    this.problem = problem
  }
}
