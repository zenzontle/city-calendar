import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';

const config = [
  {
    ignores: ['.next/**', 'out/**', 'coverage/**', 'next-env.d.ts', '.data/**'],
  },
  js.configs.recommended,
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      'react/no-multi-comp': 'error',
    },
  },
  {
    files: ['*.mjs', 'scripts/**/*.mjs', '.claude/hooks/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  prettier,
];

export default config;
