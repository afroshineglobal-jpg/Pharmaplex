import 'reflect-metadata';
import { loadConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_EMAIL_DOMAIN, DEMO_TENANT_SLUG, seedDemo } from './seed-demo';

async function main() {
  if (process.env.SEED_DEMO === 'false') return;
  const password = process.env.DEMO_PASSWORD ?? 'Demo@2026!';
  const prisma = new PrismaService(loadConfig());
  try {
    const result = await seedDemo(prisma, password);
    console.log(
      result === 'created'
        ? `Demo data loaded. Sign in to "${DEMO_TENANT_SLUG}" as owner@${DEMO_EMAIL_DOMAIN}.`
        : 'Demo data already present, nothing changed.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
