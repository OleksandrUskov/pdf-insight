import { GEMINI_DOWN_PER_DAY, MAX_DOCUMENT_CHARS, MAX_REQUEST_CHARS } from '../../shared/api'
import type { ApiProblem } from '../api/analyze-document'
import { formatNumber } from './format'

/** OCR_FAILED: every scan of a document without a text layer failed to be read, so there is no text. */
export type AnalysisProblem = ApiProblem | 'RESULT_INVALID' | 'OCR_FAILED'

interface ProblemMessage {
  message: string
  /** Whether trying the same document again can help. */
  canRetry: boolean
}

/** Every failure of the analysis step, in Polish, with whether a retry makes sense. */
export function analysisProblemMessage(problem: AnalysisProblem): ProblemMessage {
  switch (problem) {
    case 'OCR_FAILED':
      return {
        message:
          'Ten PDF składa się ze skanów, a ich odczyt (OCR) się nie udał. Spróbuj ponownie za chwilę.',
        canRetry: true,
      }
    case 'NETWORK':
      return {
        message:
          'Nie udało się połączyć z serwerem analizy. Sprawdź połączenie z internetem i spróbuj ponownie.',
        canRetry: true,
      }
    case 'TIMEOUT':
    case 'AI_TIMEOUT':
      return { message: 'Analiza trwała zbyt długo. Spróbuj ponownie za chwilę.', canRetry: true }
    case 'RATE_LIMITED':
      return {
        message: 'Wykonano zbyt wiele analiz w krótkim czasie. Spróbuj ponownie za minutę.',
        canRetry: true,
      }
    case 'BUSY':
      return {
        message: 'Serwer analizy jest teraz zajęty. Spróbuj ponownie za minutę.',
        canRetry: true,
      }
    case 'SIMULATION_LIMIT':
      // The retry button analyses the document again without the simulation.
      return {
        message: `Symulację „Gemini niedostępne” można uruchomić najwyżej ${String(GEMINI_DOWN_PER_DAY)} razy dziennie, żeby nie wyczerpać darmowego limitu modelu zapasowego. Na dziś ten limit został wykorzystany. „Spróbuj ponownie” przeanalizuje dokument bez symulacji.`,
        canRetry: true,
      }
    case 'AI_UNAVAILABLE':
      return {
        message: 'Usługa sztucznej inteligencji jest chwilowo niedostępna. Spróbuj ponownie.',
        canRetry: true,
      }
    case 'AI_INVALID_RESPONSE':
    case 'RESULT_INVALID':
    case 'INVALID_RESPONSE':
      return {
        message: 'Model AI zwrócił dane, które nie przeszły weryfikacji. Spróbuj ponownie.',
        canRetry: true,
      }
    case 'PAYLOAD_TOO_LARGE':
    case 'DOCUMENT_TOO_LONG':
      return {
        message: `Ten dokument jest zbyt długi do analizy (limit to ${formatNumber(MAX_DOCUMENT_CHARS)} znaków tekstu).`,
        canRetry: false,
      }
    case 'PAGES_TOO_LONG':
      return {
        message: `Strony tego dokumentu mają tyle tekstu, że nie da się go podzielić na części do analizy (najwyżej ${formatNumber(MAX_REQUEST_CHARS)} znaków w jednej części).`,
        canRetry: false,
      }
    case 'NO_API_URL':
      return {
        message: 'Aplikacja nie ma skonfigurowanego adresu serwera analizy.',
        canRetry: false,
      }
    case 'ORIGIN_NOT_ALLOWED':
      return { message: 'Ta strona nie ma dostępu do serwera analizy.', canRetry: false }
    case 'BAD_REQUEST':
    case 'NOT_FOUND':
    case 'METHOD_NOT_ALLOWED':
    case 'UNSUPPORTED_MEDIA_TYPE':
    case 'INTERNAL':
      return {
        message: 'Wystąpił nieoczekiwany błąd serwera analizy. Spróbuj ponownie.',
        canRetry: true,
      }
  }
}
