import { defineConfig } from 'prisma/config';

// The schema and migrations live in @pharmaplex/db. This file lets the API
// image apply them at start-up (npx prisma migrate deploy), both here in the
// monorepo and in the deployed image, where the package sits in node_modules.
export default defineConfig({
  schema: 'node_modules/@pharmaplex/db/prisma/schema.prisma',
  migrations: { path: 'node_modules/@pharmaplex/db/prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'postgresql://pharmaplex:pharmaplex@localhost:5432/pharmaplex' },
});
