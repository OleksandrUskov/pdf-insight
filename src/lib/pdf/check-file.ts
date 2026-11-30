export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024

/** The PDF specification lets the "%PDF-" header appear anywhere in the first 1024 bytes. */
const HEADER_SEARCH_BYTES = 1024

export type FileProblem = 'not-pdf' | 'empty' | 'too-large' | 'not-pdf-content'

/**
 * Checks a file before it is parsed. The name and the MIME type only say what the file claims to
 * be: browsers derive both from the extension. The header check is what catches a renamed image.
 */
export async function checkFile(file: File): Promise<FileProblem | null> {
  const claimsPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  if (!claimsPdf) return 'not-pdf'
  if (file.size === 0) return 'empty'
  if (file.size > MAX_FILE_SIZE_BYTES) return 'too-large'

  const head = new Uint8Array(await file.slice(0, HEADER_SEARCH_BYTES).arrayBuffer())
  const headText = String.fromCharCode(...head)
  return headText.includes('%PDF-') ? null : 'not-pdf-content'
}
