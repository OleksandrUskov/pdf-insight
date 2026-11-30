import { MAX_FILE_SIZE_BYTES, type FileProblem } from './pdf/check-file'
import type { ExtractionProblem } from './pdf/extraction-error'
import { formatMegabytes } from './format'

/** Every problem the user can be told about while a file is picked and read. */
export type ReadProblem =
  FileProblem | ExtractionProblem | 'too-many-files' | 'no-text' | 'reader-unavailable'

/** User-facing messages live in one place, so it is easy to see that all of them are Polish. */
export function readProblemMessage(problem: ReadProblem, file?: File): string {
  switch (problem) {
    case 'too-many-files':
      return 'Upuść jeden plik naraz.'
    case 'not-pdf':
      return 'To nie jest plik PDF. Wybierz plik z rozszerzeniem .pdf.'
    case 'empty':
      return 'Ten plik jest pusty.'
    case 'too-large':
      // Rounded up: a file just over the limit must not read as exactly the limit.
      return `Plik ma ${file ? formatMegabytes(file.size, 'up') : 'ponad 10 MB'}, a limit to ${formatMegabytes(MAX_FILE_SIZE_BYTES)}.`
    case 'not-pdf-content':
      return 'Plik ma rozszerzenie .pdf, ale w środku nie jest dokumentem PDF.'
    case 'password-protected':
      return 'Ten PDF jest zabezpieczony hasłem. Usuń hasło i wgraj go ponownie.'
    case 'unreadable':
      return 'Nie udało się odczytać tego pliku PDF. Może być uszkodzony.'
    case 'no-text':
      return 'Ten PDF nie zawiera tekstu do odczytania: to prawdopodobnie skan albo same obrazy.'
    case 'reader-unavailable':
      return 'Nie udało się uruchomić czytnika PDF. Sprawdź połączenie z internetem i spróbuj ponownie.'
  }
}
