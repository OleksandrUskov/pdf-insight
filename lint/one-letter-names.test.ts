import { fileURLToPath } from 'node:url'
import { ESLint, Linter } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, expect, it } from 'vitest'
import { oneLetterNames } from './one-letter-names.js'

const linter = new Linter({ configType: 'flat' })

const config: Linter.Config[] = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    rules: { 'no-restricted-syntax': ['error', ...oneLetterNames] },
  },
]

/** Whether the rule refuses the code. A sample that does not parse fails the test instead. */
function refused(code: string): boolean {
  const messages = linter.verify(code, config, { filename: 'sample.ts' })
  expect(messages.filter((message) => message.fatal)).toEqual([])
  return messages.some((message) => message.ruleId === 'no-restricted-syntax')
}

describe('one-letter names', () => {
  it.each([
    ['a callback parameter', 'pages.map((p) => p.page)'],
    ['a typed parameter', 'const pad = (n: number) => String(n)'],
    ['a variable', 'const k = key(item)'],
    ['a loop variable', 'for (let n = 1; n < 3; n++) {}'],
    ['an index parameter', 'items.map((item, i) => item + i)'],
    ['a parameter with a default', 'function grow(n = 1) { return n }'],
    ['a rest parameter', 'function join(...s: string[]) { return s.join() }'],
    ['an error in catch', 'try { run() } catch (e) { report(e) }'],
    ['a function', 'function f() {}'],
    ['a named function expression', 'const run = function f() { return 1 }'],
    ['a class', 'class C {}'],
    ['a named class expression', 'const Box = class B {}'],
    ['a class method', 'class Box { f() { return 1 } }'],
    ['a class field', 'class Box { n = 1 }'],
    ['a private class field', 'class Box { #n = 1 }'],
    ['a type alias', 'type R = string'],
    ['an interface', 'interface P { page: number }'],
    ['a parameter in a function type', 'type Format = (n: number) => string'],
    ['a parameter in a method signature', 'interface Api { load(k: string): void }'],
    ['a destructured array element', 'const [k, value] = entry'],
    ['a destructured property', 'const { page: p } = item'],
    ['a destructured shorthand property', 'const { x } = point'],
    ['a destructured callback parameter', 'pairs.map(([k, v]) => k + v)'],
    ['a destructured loop variable', 'for (const [k, v] of totals) {}'],
    ['a destructured default', 'const { page: p = 1 } = item'],
    ['a destructured rest element', 'const [first, ...r] = list'],
    ['a destructured error', 'try { run() } catch ({ message: m }) { report(m) }'],
    ['a nested pattern', 'const { box: { w } } = layout'],
    ['two sides that do not sort', 'items.reduce((a, b) => a + b)'],
    ['a variable inside a comparator', 'items.sort((a, b) => { const d = a - b; return d })'],
    ['destructured sides of a comparator', 'items.sort(({ at: a }, { at: b }) => a - b)'],
  ])('are refused for %s', (_, code) => {
    expect(refused(code)).toBe(true)
  })

  it.each([
    ['the two sides of a sort comparator', 'values.sort((a, b) => a - b)'],
    ['the two sides of toSorted', 'values.toSorted((a, b) => a.at - b.at)'],
    ['a parameter that is not used', 'Array.from({ length: 3 }, (_, index) => index)'],
    ['a type parameter', 'function first<T>(items: T[]): T | undefined { return items[0] }'],
    ['the key of a mapped type', 'type Flags<Keys extends string> = { [K in Keys]: boolean }'],
    ['an import, which keeps its library’s name', "import { z } from 'zod'"],
    ['the keys of a plain object', 'const point = { x: 1, y: 2 }'],
    ['the keys of an object type', 'interface Point { x: number; y: number }'],
    ['a computed class key, checked where its name is declared', 'class Box { [k] = 1 }'],
    ['a property of another object', 'const left = box.x + point.y'],
    ['a name of two letters', 'const at = text.indexOf(needle)'],
  ])('are allowed for %s', (_, code) => {
    expect(refused(code)).toBe(false)
  })
})

describe('the project’s ESLint config', () => {
  const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) })

  it.each([
    'src/sample.ts',
    'src/sample.tsx',
    'worker/src/sample.ts',
    'lint/sample.js',
    'sample.mjs',
  ])('applies the rule to %s', async (file) => {
    const fileConfig = (await eslint.calculateConfigForFile(file)) as Linter.Config | undefined
    expect(fileConfig?.rules?.['no-restricted-syntax']).toEqual([2, ...oneLetterNames])
  })
})
