import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateAnalysis } from '../../shared/analysis-schema'
import { briefExample } from '../../shared/fixtures/brief-example'
import { JsonPreview } from './JsonPreview'

/** Catches the file the browser would save, instead of saving it. */
function catchDownload(): () => Promise<unknown> {
  let saved: Blob | undefined
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    saved = blob as Blob
    return 'blob:test'
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  return async () => {
    if (!saved) throw new Error('nothing was downloaded')
    return JSON.parse(await saved.text()) as unknown
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('JsonPreview', () => {
  it('downloads the result itself, valid against the schema of the brief', async () => {
    const downloaded = catchDownload()
    render(<JsonPreview result={briefExample} />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Pobierz plik .json' }))

    const file = await downloaded()
    expect(file).toEqual(briefExample)
    expect(validateAnalysis(file).success).toBe(true)
  })

  it('lets the keyboard reach the preview, which scrolls', () => {
    render(<JsonPreview result={briefExample} />)

    expect(screen.getByRole('region', { name: 'Podgląd danych JSON' })).toHaveAttribute(
      'tabindex',
      '0',
    )
  })
})
