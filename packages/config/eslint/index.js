// Shared ESLint flat-config building blocks for PharmaPlex.
//
// The root eslint.config.js composes these. Each package's dependency
// boundaries (implementation architecture, section 1) are enforced here with
// `no-restricted-imports`, so a wrong-way import fails lint and CI.

import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Files that are never linted. */
export const ignores = {
  ignores: [
    '**/node_modules/**',
    '**/dist/**',
    '**/build/**',
    '**/coverage/**',
    '**/.turbo/**',
    '**/src/generated/**',
    '**/*.d.ts',
  ],
};

/** Rules for every TypeScript file. */
export const typescript = [
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    rules: {
      // Unused values are mistakes, but a leading underscore marks "on purpose".
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'inline-type-imports', disallowTypeAnnotations: false },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
    },
  },
  {
    // NestJS injects constructor parameters by their runtime class, so a
    // class used only as a constructor type must stay a value import.
    files: ['apps/api/**/*.ts', 'apps/worker/**/*.ts', 'packages/platform/**/*.ts'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
  {
    files: ['infra/scripts/**/*.{js,mjs}', 'packages/config/bin/**/*.mjs'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.{test,spec}.{ts,tsx}', '**/test/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-non-null-assertion': 'off' },
  },
];

/** Node processes: API, worker, db package, scripts and config files. */
export const node = (files) => ({
  files,
  languageOptions: { globals: { ...globals.node } },
});

/** Service workers (plain JS in an app's public folder). */
export const serviceWorker = (files) => ({
  files,
  languageOptions: { globals: { ...globals.serviceworker } },
});

/** React apps and the ui package. */
export const react = (files) => [
  {
    files,
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
];

/**
 * One boundary: files matching `files` may not import anything matching
 * `forbid` (package names or globs). `why` is shown in the lint message.
 */
export const boundary = (files, forbid, why) => ({
  files,
  rules: {
    'no-restricted-imports': ['error', { patterns: [{ group: forbid, message: why }] }],
  },
});

const APPS = ['**/apps/**', '@pharmaplex/api', '@pharmaplex/worker', '@pharmaplex/web', '@pharmaplex/portal'];
const NEST_AND_PRISMA = ['@nestjs/*', '@prisma/*', 'prisma', 'bullmq', 'ioredis', 'pg', 'minio'];
const REACT = ['react', 'react-dom', 'react/*', 'react-dom/*'];

/**
 * The dependency rules of the implementation architecture, section 1.
 * Order matters only for readability: each block covers different files.
 */
export const boundaries = [
  boundary(
    ['packages/domain/**/*.ts'],
    ['@pharmaplex/*', ...NEST_AND_PRISMA, ...REACT, 'zod', ...APPS],
    'packages/domain is pure business rules: it may not import other packages, frameworks or apps.',
  ),
  boundary(
    ['packages/contracts/**/*.ts'],
    [
      '@pharmaplex/db',
      '@pharmaplex/platform',
      '@pharmaplex/ui',
      '@pharmaplex/api-client',
      ...NEST_AND_PRISMA,
      ...REACT,
      ...APPS,
    ],
    'packages/contracts may use only zod and @pharmaplex/domain.',
  ),
  boundary(
    ['packages/db/**/*.ts'],
    ['@pharmaplex/platform', '@pharmaplex/ui', '@pharmaplex/api-client', '@nestjs/*', ...REACT, ...APPS],
    'packages/db may use Prisma, pg and @pharmaplex/contracts only.',
  ),
  boundary(
    ['packages/platform/**/*.ts'],
    ['@pharmaplex/ui', '@pharmaplex/api-client', ...REACT, ...APPS],
    'packages/platform is backend infrastructure: no apps, React or UI packages.',
  ),
  boundary(
    ['packages/ui/**/*.{ts,tsx}'],
    ['@pharmaplex/db', '@pharmaplex/platform', '@pharmaplex/api-client', ...NEST_AND_PRISMA, ...APPS],
    'packages/ui is presentation only: no API client, database or backend code.',
  ),
  boundary(
    ['packages/api-client/**/*.ts'],
    ['@pharmaplex/db', '@pharmaplex/platform', '@pharmaplex/ui', ...NEST_AND_PRISMA, ...APPS],
    'packages/api-client may depend on @pharmaplex/contracts only.',
  ),
  boundary(
    ['apps/api/**/*.ts', 'apps/worker/**/*.ts'],
    ['@pharmaplex/ui', '@pharmaplex/api-client', ...REACT, '**/apps/web/**', '**/apps/portal/**'],
    'Backend apps may not import frontend packages or apps.',
  ),
  boundary(
    ['apps/web/**/*.{ts,tsx}', 'apps/portal/**/*.{ts,tsx}'],
    ['@pharmaplex/db', '@pharmaplex/platform', ...NEST_AND_PRISMA, '**/apps/api/**', '**/apps/worker/**'],
    'Frontend apps talk to the backend over HTTP only: no database, platform or backend imports.',
  ),
];

/** Turns off formatting rules that Prettier owns. Must be last. */
export { prettier };
