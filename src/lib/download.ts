/** Long enough for any browser to have read the file; the blob is a few kilobytes. */
export const REVOKE_AFTER_MS = 40_000

/** Saves data as a .json file named after the analysed PDF ("umowa.pdf" → "umowa.json"). */
export function downloadJson(data: unknown, pdfFileName: string): void {
  const baseName = pdfFileName.replace(/\.pdf$/i, '') || 'analiza'
  const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${baseName}.json`
  link.click()
  // The download starts after this task; revoking the URL at once can cancel it in some browsers.
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, REVOKE_AFTER_MS)
}
