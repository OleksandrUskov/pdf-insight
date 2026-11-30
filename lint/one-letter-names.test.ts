import { Linter } from 'eslint'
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
    ['two sides that do not sort', 'items.reduce((a, b) => a + b)'],
    ['a variable inside a comparator', 'items.sort((a, b) => { const d = a - b; return d })'],
  ])('are refused for %s', (_, code) => {
    expect(refused(code)).toBe(true)
  })

  it.each([
    ['the two sides of a sort comparator', 'values.sort((a, b) => a - b)'],
    ['the two sides of toSorted', 'values.toSorted((a, b) => a.at - b.at)'],
    ['a parameter that is not used', 'Array.from({ length: 3 }, (_, index) => index)'],
    ['a type parameter', 'function first<T>(items: T[]): T | undefined { return items[0] }'],
    ['a property of another object', 'const left = box.x + point.y'],
    ['a name of two letters', 'const at = text.indexOf(needle)'],
  ])('are allowed for %s', (_, code) => {
    expect(refused(code)).toBe(false)
  })
})
