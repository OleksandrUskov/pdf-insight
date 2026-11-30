import type { PDFPageProxy } from 'pdfjs-dist'

/** A scanned page as an image for OCR: base64 JPEG, without the data-URL prefix. */
export interface PageImage {
  mimeType: 'image/jpeg'
  data: string
}

/** The long side of the image: enough for small print, small enough to send in one request. */
const LONG_SIDE_PX = 1600
const JPEG_QUALITY = 0.85

/** Draws a page the way a reader sees it, on a white background, and encodes it as JPEG. */
export async function renderPageImage(page: PDFPageProxy): Promise<PageImage> {
  const size = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: LONG_SIDE_PX / Math.max(size.width, size.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport, background: '#ffffff' }).promise

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result)
        else reject(new Error('The page could not be encoded as JPEG'))
      },
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
  return { mimeType: 'image/jpeg', data: await toBase64(blob) }
}

/** Base64 of a blob, in chunks: spreading a whole image into one call would overflow the stack. */
export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  }
  return btoa(binary)
}
