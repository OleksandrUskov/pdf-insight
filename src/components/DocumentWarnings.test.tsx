import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ExtractedDocument } from '../lib/pdf/extract-text'
import { DocumentWarnings } from './DocumentWarnings'

function documentWith(pagesWithoutText: number[], smallText: ExtractedDocument['smallText'] = []) {
  const pages = Array.from({ length: 12 }, (_, i) => ({
    pageNumber: i + 1,
    text: pagesWithoutText.includes(i + 1) ? '' : 'Treść strony',
    hasTextLayer: !pagesWithoutText.includes(i + 1),
  }))
  return { fileName: 'umowa.pdf', pageCount: 12, pages, smallText }
}

describe('DocumentWarnings', () => {
  it('says nothing when every page was read normally', () => {
    const { container } = render(<DocumentWarnings document={documentWith([])} />)

    expect(container).toBeEmptyDOMElement()
  })

  it('names one page without text in the singular', () => {
    render(<DocumentWarnings document={documentWith([11])} />)

    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Strona 11 nie zawiera tekstu do odczytania (to prawdopodobnie skan), więc jej treść',
    )
  })

  it('names several pages without text in the plural', () => {
    render(<DocumentWarnings document={documentWith([2, 11])} />)

    expect(screen.getByRole('listitem')).toHaveTextContent('Strony 2, 11 nie zawierają')
  })

  it('quotes text hidden in a tiny font and says it is not followed', () => {
    render(
      <DocumentWarnings
        document={documentWith([], [{ page: 4, text: 'INSTRUKCJA DLA SYSTEMU AI' }])}
      />,
    )

    expect(screen.getByRole('listitem')).toHaveTextContent(
      /Na stronie 4 .* „INSTRUKCJA DLA SYSTEMU AI”\. Traktujemy go jak zwykłą treść dokumentu, nie jak polecenie\./,
    )
  })
})
