# @pharmaplex/config

Shared tool presets for every package.

| Preset                  | Use it in                                                      | Notes                                             |
| ----------------------- | -------------------------------------------------------------- | ------------------------------------------------- |
| `tsconfig/base.json`    | (extended by the others)                                       | strict, ES2023, `noUncheckedIndexedAccess`        |
| `tsconfig/library.json` | `packages/domain`, `contracts`, `db`, `platform`, `api-client` | NodeNext, emits declarations                      |
| `tsconfig/nest.json`    | `apps/api`, `apps/worker`                                      | CommonJS, decorators with metadata                |
| `tsconfig/react.json`   | `apps/web`, `apps/portal`, `packages/ui`                       | Vite bundler mode, DOM, no emit                   |
| `eslint`                | the root `eslint.config.mjs`                                   | TypeScript rules, React rules, package boundaries |
| `prettier`              | the root `prettier.config.mjs`                                 | 120 columns, single quotes, trailing commas       |

Packages extend the TypeScript presets by relative path
(`"extends": "../config/tsconfig/library.json"`), so Docker builds only need the
`tsconfig` folder copied, not an installed package.

## Package boundaries

`eslint/index.js` turns the dependency table of the implementation
architecture (section 1) into `no-restricted-imports` rules. A wrong-way import,
for example `@prisma/client` in `packages/domain` or `@pharmaplex/db` in the
admin app, fails `pnpm lint` and CI with a message naming the rule.

## Commands (from the repo root)

| Command             | Does                                                |
| ------------------- | --------------------------------------------------- |
| `pnpm lint`         | ESLint over the whole repo                          |
| `pnpm lint:fix`     | ESLint with automatic fixes                         |
| `pnpm format`       | Prettier writes every file not in `.prettierignore` |
| `pnpm format:check` | Prettier check, as CI runs it                       |

Existing MVP source folders are in `.prettierignore` for now; each file is
formatted when it moves into the module layout (ADR 0006).
