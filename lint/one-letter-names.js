// @ts-check

/**
 * A name says what it holds. ESLint's own `id-length` cannot tell a sort comparator from any other
 * function, so the rule is written as syntax selectors for `no-restricted-syntax`.
 *
 * Refused: a one-letter name wherever this code declares one. That is a variable, a parameter, a
 * function, a class, a class method or field, a caught error, a type alias, an interface, and a
 * parameter in a function type or method signature, whether it is written plainly, destructured,
 * with a default or as a rest element. A pattern is checked at any depth.
 *
 * Allowed: the two sides of a comparator passed to `sort()` or `toSorted()`, `(a, b) => …`, an
 * idiom every reader knows; a type parameter such as `<T>`; `_` for a parameter that is not used.
 *
 * Not checked: an import keeps the name its library gives it (Zod's `z`), and the keys of a plain
 * object or an object type follow the shape that an API or a schema asks for.
 *
 * `lint/one-letter-names.test.ts` proves the rule both ways: what it refuses and what it lets pass.
 */

const ONE_LETTER = '/^[^_]$/'
const SORT_COMPARATOR = 'CallExpression[callee.property.name=/^(sort|toSorted)$/] > :function'
const SIGNATURE = [
  'TSFunctionType',
  'TSConstructorType',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSMethodSignature',
  'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression',
].join(', ')
const NAMED = [
  'FunctionDeclaration',
  'FunctionExpression',
  'ClassDeclaration',
  'ClassExpression',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
].join(', ')

const message =
  'Name it for what it holds. One letter is allowed only for the two sides of a sort comparator, (a, b) => …; a parameter that is not used is written _.'

/** Entries for `no-restricted-syntax`. */
export const oneLetterNames = [
  // Declared by name.
  `VariableDeclarator > Identifier.id[name=${ONE_LETTER}]`,
  `:function:not(${SORT_COMPARATOR}) > Identifier.params[name=${ONE_LETTER}]`,
  `:matches(${SIGNATURE}) > Identifier.params[name=${ONE_LETTER}]`,
  `CatchClause > Identifier.param[name=${ONE_LETTER}]`,
  `:matches(${NAMED}) > Identifier.id[name=${ONE_LETTER}]`,
  // A computed key, `[key]() {}`, uses a name declared elsewhere, and is checked there.
  `ClassBody > [computed=false] > :matches(Identifier, PrivateIdentifier).key[name=${ONE_LETTER}]`,
  // Declared inside a pattern: destructured, with a default or as a rest element.
  `ArrayPattern > Identifier.elements[name=${ONE_LETTER}]`,
  `ObjectPattern > Property > Identifier.value[name=${ONE_LETTER}]`,
  `AssignmentPattern > Identifier.left[name=${ONE_LETTER}]`,
  `RestElement > Identifier.argument[name=${ONE_LETTER}]`,
].map((selector) => ({ selector, message }))
