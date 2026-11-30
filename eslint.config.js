import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier/flat'
import jsxA11y from 'eslint-plugin-jsx-a11y-x'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { oneLetterNames } from './lint/one-letter-names.js'

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'worker/.wrangler']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
      jsxA11y.configs.recommended,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // The brief forbids both; make them errors, not warnings.
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      // A region that scrolls, as the JSON preview does, may take focus so the keyboard scrolls it.
      'jsx-a11y-x/no-noninteractive-tabindex': [
        'error',
        { tags: [], roles: ['tabpanel', 'region'], allowExpressionValues: true },
      ],
    },
  },
  {
    // The project's own JavaScript: the ESLint and commitlint configs and the names rule.
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    // A name says what it holds, in every file; lint/one-letter-names.js says what is allowed.
    files: ['**/*.{ts,tsx,js,mjs,cjs}'],
    rules: { 'no-restricted-syntax': ['error', ...oneLetterNames] },
  },
  {
    // The Worker is a server: one structured log line per request is its observability.
    // console.log stays forbidden; info and error are the only levels it uses.
    files: ['worker/**/*.ts'],
    languageOptions: { globals: globals.serviceworker },
    rules: {
      'no-console': ['error', { allow: ['info', 'error'] }],
    },
  },
  {
    // A command-line script: what it prints is its report.
    files: ['e2e/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: { 'no-console': 'off' },
  },
  // Turns off formatting rules that would fight with Prettier. Must stay last.
  prettier,
])
