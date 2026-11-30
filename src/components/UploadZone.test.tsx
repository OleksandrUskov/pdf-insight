import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { UploadZone } from './UploadZone'

const pdf = (name: string) => new File(['%PDF-1.7'], name, { type: 'application/pdf' })

describe('UploadZone', () => {
  it('is a labelled file input that the keyboard reaches', async () => {
    const user = userEvent.setup()
    render(<UploadZone onFile={vi.fn()} onTooManyFiles={vi.fn()} />)

    await user.tab()

    expect(screen.getByLabelText(/Przeciągnij plik PDF tutaj/)).toHaveFocus()
  })

  it('passes on the one file the user picked', async () => {
    const user = userEvent.setup()
    const onFile = vi.fn()
    render(<UploadZone onFile={onFile} onTooManyFiles={vi.fn()} />)

    await user.upload(screen.getByLabelText(/Przeciągnij plik PDF tutaj/), pdf('umowa.pdf'))

    expect(onFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'umowa.pdf' }))
  })

  it('refuses several files at once instead of silently taking the first', async () => {
    const user = userEvent.setup()
    const onFile = vi.fn()
    const onTooManyFiles = vi.fn()
    render(<UploadZone onFile={onFile} onTooManyFiles={onTooManyFiles} />)
    const input = screen.getByLabelText(/Przeciągnij plik PDF tutaj/)
    input.setAttribute('multiple', '')

    await user.upload(input, [pdf('a.pdf'), pdf('b.pdf')])

    expect(onTooManyFiles).toHaveBeenCalledOnce()
    expect(onFile).not.toHaveBeenCalled()
  })

  it('cannot be used while a file is being read', () => {
    render(<UploadZone disabled onFile={vi.fn()} onTooManyFiles={vi.fn()} />)

    expect(screen.getByLabelText(/Przeciągnij plik PDF tutaj/)).toBeDisabled()
  })
})
