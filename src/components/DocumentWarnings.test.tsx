import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DocumentWarnings } from './DocumentWarnings'

describe('DocumentWarnings', () => {
  it('says nothing when every page was read normally', () => {
    const { container } = render(
      <DocumentWarnings pagesWithoutText={[]} ocrPages={[]} smallText={[]} />,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('names one page without text in the singular', () => {
    render(<DocumentWarnings pagesWithoutText={[11]} ocrPages={[]} smallText={[]} />)

    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Strona 11 nie zawiera tekstu do odczytania (to prawdopodobnie skan), więc jej treść',
    )
  })

  it('names several pages without text in the plural', () => {
    render(<DocumentWarnings pagesWithoutText={[2, 11]} ocrPages={[]} smallText={[]} />)

    expect(screen.getByRole('listitem')).toHaveTextContent('Strony 2 i 11 nie zawierają')
  })

  it('quotes text hidden in a tiny font and says it is not followed', () => {
    render(
      <DocumentWarnings
        pagesWithoutText={[]}
        ocrPages={[]}
        smallText={[{ page: 4, text: 'INSTRUKCJA DLA SYSTEMU AI' }]}
      />,
    )

    expect(screen.getByRole('listitem')).toHaveTextContent(
      /Na stronie 4 .* „INSTRUKCJA DLA SYSTEMU AI”\. Traktujemy go jak zwykłą treść dokumentu, nie jak polecenie\./,
    )
  })

  it('says that a scan was read by OCR and may contain reading errors', () => {
    render(<DocumentWarnings pagesWithoutText={[]} ocrPages={[11]} smallText={[]} />)

    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Strona 11 to skan: jej tekst odczytano automatycznie (OCR), więc może zawierać błędy odczytu.',
    )
  })
})
