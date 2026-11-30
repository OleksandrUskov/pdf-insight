import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { UploadZone } from './UploadZone'

const pdf = (name: string) => new File(['%PDF-1.7'], name, { type: 'application/pdf' })

/** A drag of files from the disk, as the browser describes it. */
const filesDrag = (...files: File[]) => ({ dataTransfer: { types: ['Files'], files } })

const zone = () => screen.getByText(/Przeciągnij plik PDF tutaj/).closest('.upload-zone')

describe('UploadZone, dragging a file', () => {
  it('analyses a PDF dropped anywhere on the page, and keeps the browser from opening it', () => {
    const onFile = vi.fn()
    render(<UploadZone onFile={onFile} onTooManyFiles={vi.fn()} />)

    const notCancelled = fireEvent.drop(document.body, filesDrag(pdf('umowa.pdf')))

    expect(notCancelled).toBe(false)
    expect(onFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'umowa.pdf' }))
  })

  it('takes a PDF dropped on the zone once', () => {
    const onFile = vi.fn()
    render(<UploadZone onFile={onFile} onTooManyFiles={vi.fn()} />)

    fireEvent.drop(screen.getByText(/Przeciągnij plik PDF tutaj/), filesDrag(pdf('umowa.pdf')))

    expect(onFile).toHaveBeenCalledOnce()
  })

  it('refuses several files dropped at once', () => {
    const onFile = vi.fn()
    const onTooManyFiles = vi.fn()
    render(<UploadZone onFile={onFile} onTooManyFiles={onTooManyFiles} />)

    fireEvent.drop(document.body, filesDrag(pdf('a.pdf'), pdf('b.pdf')))

    expect(onTooManyFiles).toHaveBeenCalledOnce()
    expect(onFile).not.toHaveBeenCalled()
  })

  it('ignores a file dropped while another is being read, and still keeps it from opening', () => {
    const onFile = vi.fn()
    render(<UploadZone disabled onFile={onFile} onTooManyFiles={vi.fn()} />)

    expect(fireEvent.drop(document.body, filesDrag(pdf('umowa.pdf')))).toBe(false)
    expect(onFile).not.toHaveBeenCalled()
  })

  it('takes over the drag of a file, and leaves the drag of text alone', () => {
    render(<UploadZone onFile={vi.fn()} onTooManyFiles={vi.fn()} />)

    expect(fireEvent.dragOver(document.body, filesDrag(pdf('umowa.pdf')))).toBe(false)
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['text/plain'] } })).toBe(
      true,
    )
    expect(fireEvent.drop(document.body, { dataTransfer: { types: ['text/plain'] } })).toBe(true)
  })

  it('highlights the zone while a file is over the page, across the elements it crosses', () => {
    render(<UploadZone onFile={vi.fn()} onTooManyFiles={vi.fn()} />)
    const title = screen.getByText(/Przeciągnij plik PDF tutaj/)

    fireEvent.dragEnter(document.body, filesDrag(pdf('umowa.pdf')))
    fireEvent.dragEnter(title, filesDrag(pdf('umowa.pdf')))
    fireEvent.dragLeave(document.body, filesDrag(pdf('umowa.pdf')))
    expect(zone()).toHaveClass('upload-zone--dragging')

    fireEvent.dragLeave(title, filesDrag(pdf('umowa.pdf')))
    expect(zone()).not.toHaveClass('upload-zone--dragging')
  })

  it('stops listening to the page once it is gone', () => {
    const onFile = vi.fn()
    const { unmount } = render(<UploadZone onFile={onFile} onTooManyFiles={vi.fn()} />)
    unmount()

    fireEvent.drop(document.body, filesDrag(pdf('umowa.pdf')))

    expect(onFile).not.toHaveBeenCalled()
  })
})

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
