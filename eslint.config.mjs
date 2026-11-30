// One ESLint config for the whole monorepo. Building blocks and the package
// dependency boundaries live in @pharmaplex/config/eslint.
import { boundaries, ignores, node, prettier, react, serviceWorker, typescript } from '@pharmaplex/config/eslint';

export default [
  ignores,
  ...typescript,
  node([
    'apps/api/**/*.ts',
    'apps/worker/**/*.ts',
    'packages/{db,platform,config}/**/*.{ts,js,mjs}',
    'infra/scripts/**/*.{js,mjs}',
    '*.{js,mjs,cjs}',
    '**/*.config.{ts,js,mjs}',
  ]),
  ...react(['apps/web/src/**/*.{ts,tsx}', 'apps/portal/src/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}']),
  serviceWorker(['apps/*/public/sw.js']),
  ...boundaries,
  prettier,
];
