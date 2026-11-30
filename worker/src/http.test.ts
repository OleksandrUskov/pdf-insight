import { describe, expect, it } from 'vitest'
import { corsHeaders, parseAllowedOrigins, readBodyWithLimit } from './http'

const allowed = parseAllowedOrigins('https://oleksandruskov.github.io, http://localhost:5173')

describe('corsHeaders', () => {
  it('allows the demo origin, and only by exact match', () => {
    expect(corsHeaders('https://oleksandruskov.github.io', allowed)).toMatchObject({
      'Access-Control-Allow-Origin': 'https://oleksandruskov.github.io',
      Vary: 'Origin',
    })
  })

  it.each([
    'https://oleksandruskov.github.io.evil.example',
    'https://evil.example',
    'http://oleksandruskov.github.io',
  ])('gives %s no permission', (origin) => {
    expect(corsHeaders(origin, allowed)).toEqual({ Vary: 'Origin' })
  })

  it('gives a request without an Origin no permission', () => {
    expect(corsHeaders(null, allowed)).toEqual({ Vary: 'Origin' })
  })
})

describe('readBodyWithLimit', () => {
  const post = (body: string) => new Request('https://api.test/', { method: 'POST', body })

  it('reads a body within the limit', async () => {
    expect(await readBodyWithLimit(post('{"ok":true}'), 100)).toBe('{"ok":true}')
  })

  it('stops reading past the limit, even without a Content-Length', async () => {
    expect(await readBodyWithLimit(post('x'.repeat(101)), 100)).toBeNull()
  })

  it('counts bytes, not characters: Polish letters take two', async () => {
    expect(await readBodyWithLimit(post('ą'.repeat(51)), 100)).toBeNull()
  })
})
