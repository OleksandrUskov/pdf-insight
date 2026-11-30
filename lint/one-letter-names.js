// @ts-check

/**
 * A name says what it holds. ESLint's own `id-length` cannot tell a sort comparator from any other
 * function, so the rule is written as syntax selectors for `no-restricted-syntax`: a one-letter
 * name is refused wherever a name is declared, except for the two sides of a comparator passed to
 * `sort()` or `toSorted()`, `(a, b) => …`, an idiom every reader knows. A type parameter such as
 * `<T>` is not a declared value and stays allowed; a parameter that is not used is written `_`.
 *
 * `lint/one-letter-names.test.ts` proves the rule both ways: what it refuses and what it lets pass.
 */

const ONE_LETTER = '/^[^_]$/'
const SORT_COMPARATOR = 'CallExpression[callee.property.name=/^(sort|toSorted)$/] > :function'

const message =
  'Name it for what it holds. One letter is allowed only for the two sides of a sort comparator, (a, b) => …; a parameter that is not used is written _.'

/** Entries for `no-restricted-syntax`. */
export const oneLetterNames = [
  `VariableDeclarator > Identifier.id[name=${ONE_LETTER}]`,
  `:function:not(${SORT_COMPARATOR}) > Identifier.params[name=${ONE_LETTER}]`,
  `:function:not(${SORT_COMPARATOR}) > AssignmentPattern.params > Identifier.left[name=${ONE_LETTER}]`,
  `:function > RestElement.params > Identifier.argument[name=${ONE_LETTER}]`,
  `FunctionDeclaration > Identifier.id[name=${ONE_LETTER}]`,
  `CatchClause > Identifier.param[name=${ONE_LETTER}]`,
].map((selector) => ({ selector, message }))
