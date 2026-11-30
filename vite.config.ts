/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages serves the app from https://<user>.github.io/pdf-insight/,
// so every asset URL has to be prefixed with the repository name.
export default defineConfig({
  base: '/pdf-insight/',
  plugins: [react()],
  test: {
    projects: [
      {
        // React components need a DOM.
        extends: true,
        test: {
          name: 'app',
          environment: 'happy-dom',
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['./src/test/setup.ts'],
        },
      },
      {
        // Plain logic shared with the Worker, the Worker itself and the lint rules run without one.
        extends: true,
        test: {
          name: 'shared',
          environment: 'node',
          include: ['shared/**/*.test.ts', 'worker/**/*.test.ts', 'lint/**/*.test.ts'],
        },
      },
    ],
  },
})
