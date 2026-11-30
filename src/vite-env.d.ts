/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The Worker's public URL, e.g. https://pdf-insight-api.<account>.workers.dev. Not a secret. */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
