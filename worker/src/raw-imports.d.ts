/** Vite and Vitest import any file as text with `?raw`; the tests read wrangler.jsonc this way. */
declare module '*?raw' {
  const content: string
  export default content
}
