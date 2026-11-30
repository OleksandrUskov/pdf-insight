import { describe, expect, it } from 'vitest'
import { toBase64 } from './page-image'

describe('toBase64', () => {
  it('encodes a blob as plain base64, without a data-URL prefix', async () => {
    expect(await toBase64(new Blob(['hello']))).toBe('aGVsbG8=')
  })

  it('encodes a blob larger than one chunk without losing bytes', async () => {
    const bytes = new Uint8Array(100_000).map((_, index) => index % 251)

    const decoded = atob(await toBase64(new Blob([bytes])))

    expect(decoded.length).toBe(bytes.length)
    expect(decoded.charCodeAt(99_999)).toBe(99_999 % 251)
  })
})
