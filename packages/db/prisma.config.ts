import { defineConfig } from 'prisma/config';

// Run Prisma commands from this package: pnpm --filter @pharmaplex/db exec prisma <command>
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'postgresql://pharmaplex:pharmaplex@localhost:5432/pharmaplex' },
});
