import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { App } from './App'

describe('App', () => {
  it('shows the product name as the main heading', () => {
    render(<App />)

    expect(screen.getByRole('heading', { level: 1, name: 'PDF Insight' })).toBeInTheDocument()
  })

  it('explains in Polish why a file that is not a PDF is refused', async () => {
    // A user can switch the file dialog to "all files", so the accept attribute is not a guard.
    const user = userEvent.setup({ applyAccept: false })
    render(<App />)

    await user.upload(
      screen.getByLabelText(/Przeciągnij plik PDF tutaj/),
      new File(['hello'], 'notatki.txt', { type: 'text/plain' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('To nie jest plik PDF')
  })

  it('explains that an image renamed to .pdf is not a PDF inside', async () => {
    const user = userEvent.setup()
    render(<App />)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    await user.upload(
      screen.getByLabelText(/Przeciągnij plik PDF tutaj/),
      new File([png], 'skan.pdf', { type: 'application/pdf' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('w środku nie jest dokumentem PDF')
  })
})
