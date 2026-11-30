import { describe, expect, it } from 'vitest'
import { checkFile } from './check-file'

const pdfFile = (bytes: BlobPart, name = 'umowa.pdf') =>
  new File([bytes], name, { type: 'application/pdf' })

describe('checkFile', () => {
  it('accepts a file that starts with the PDF header', async () => {
    expect(await checkFile(pdfFile('%PDF-1.7\n…'))).toBeNull()
  })

  it('accepts a header after a few leading bytes, as the PDF format allows', async () => {
    expect(await checkFile(pdfFile('\n\n%PDF-1.4'))).toBeNull()
  })

  it('rejects a file that does not even claim to be a PDF', async () => {
    const text = new File(['hello'], 'notes.txt', { type: 'text/plain' })

    expect(await checkFile(text)).toBe('not-pdf')
  })

  it('rejects an empty PDF', async () => {
    expect(await checkFile(pdfFile(''))).toBe('empty')
  })

  it('rejects a file of 10 MB and one byte: the brief sets the limit at 10 MB', async () => {
    expect(await checkFile(pdfFile(new Uint8Array(10 * 1024 * 1024 + 1)))).toBe('too-large')
  })

  it('accepts a PDF of exactly 10 MB', async () => {
    const exactly = new Uint8Array(10 * 1024 * 1024)
    exactly.set(new TextEncoder().encode('%PDF-1.7'))

    expect(await checkFile(pdfFile(exactly))).toBeNull()
  })

  it('rejects an image renamed to .pdf, which the extension and MIME type would let through', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    expect(await checkFile(pdfFile(png, 'skan.pdf'))).toBe('not-pdf-content')
  })
})
