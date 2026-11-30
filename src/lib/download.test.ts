import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadJson, REVOKE_AFTER_MS } from './download'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('downloadJson', () => {
  it('saves the JSON under the name of the PDF, and frees the file only after the download began', () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:result')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('Umowa 14-2026.json')
      expect(this.href).toBe('blob:result')
    })

    downloadJson({ summary: 'ok' }, 'Umowa 14-2026.PDF')

    expect(create).toHaveBeenCalledOnce()
    expect(click).toHaveBeenCalledOnce()
    expect(revoke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(REVOKE_AFTER_MS)
    expect(revoke).toHaveBeenCalledWith('blob:result')
  })
})
