import 'reflect-metadata';
import { loadConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_EMAIL_DOMAIN, DEMO_TENANT_SLUG, seedDemo } from './seed-demo';
import { seedDemoProcurement } from './seed-procurement';
import { seedDemoSales } from './seed-sales';
import { seedDemoShelves } from './seed-shelves';
import { seedDemoLoyalty } from './seed-loyalty';
import { seedDemoProductInfo } from './product-info';
import { seedDemoStock } from './seed-stock';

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
    const stock = await seedDemoStock(prisma);
    if (stock === 'created') console.log('Demo opening stock loaded.');
    const procurement = await seedDemoProcurement(prisma);
    if (procurement === 'created') console.log('Demo suppliers and purchase orders loaded.');
    if ((await seedDemoShelves(prisma)) === 'created') console.log('Demo racks and shelves loaded.');
    if ((await seedDemoLoyalty(prisma)) === 'created') console.log('Demo customers, points and discount codes loaded.');
    const described = await seedDemoProductInfo(prisma);
    if (described) console.log(`Demo product descriptions added to ${described} products.`);
    const sales = await seedDemoSales(prisma);
    if (sales === 'created') console.log('Demo sales history loaded.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
