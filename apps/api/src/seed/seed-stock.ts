import type { PrismaService } from '../prisma/prisma.service';
import { applyMovement } from '../stock/ledger';
import { addDays, lagosToday } from '../stock/lagos-date';
import { DEMO_EMAIL_DOMAIN, DEMO_TENANT_SLUG } from './seed-demo';

/** Small deterministic pseudo-random number in [min, max] for demo data. */
function pick(seed: number, min: number, max: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return min + Math.floor((x - Math.floor(x)) * (max - min + 1));
}

function batchNumber(manufacturer: string | null, productIndex: number, k: number): string {
  const prefix = (manufacturer ?? 'GEN').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
  return `${prefix}${String(pick(productIndex * 31 + k, 10000, 99999))}`;
}

/**
 * Opening stock for the demo chain: two batches per product at the warehouse,
 * one or two at each branch, a few batches close to expiry, one or two already
 * expired, and some products under their reorder level at Ikeja. Only runs
 * once, when the demo tenant has no stock movements yet.
 */
export async function seedDemoStock(prisma: PrismaService): Promise<'created' | 'exists' | 'no-tenant'> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (!tenant) return 'no-tenant';
  const today = lagosToday();

  return prisma.withTenant(tenant.id, async (tx) => {
    if ((await tx.stockMovement.count()) > 0) return 'exists';

    const store = await tx.user.findUniqueOrThrow({
      where: { tenantId_email: { tenantId: tenant.id, email: `store@${DEMO_EMAIL_DOMAIN}` } },
    });
    const locations = await tx.location.findMany();
    const warehouse = locations.find((l) => l.kind === 'WAREHOUSE')!;
    const ikeja = locations.find((l) => l.name.startsWith('Ikeja'))!;
    const lekki = locations.find((l) => l.name.startsWith('Lekki'))!;
    const products = await tx.product.findMany({ orderBy: { sku: 'asc' } });

    for (const [i, p] of products.entries()) {
      const reorderLevel = p.packSize <= 100 ? p.packSize * 2 : p.packSize;
      await tx.product.update({ where: { id: p.id }, data: { reorderLevel } });

      const batches = [];
      for (let k = 0; k < 3; k++) {
        const days = k === 0 ? pick(i * 7 + 1, 25, 200) : pick(i * 7 + k + 1, 220, 720);
        batches.push(
          await tx.batch.create({
            data: {
              tenantId: tenant.id, productId: p.id, batchNumber: batchNumber(p.manufacturer, i, k),
              expiryDate: new Date(`${addDays(today, days)}T00:00:00Z`),
            },
          }),
        );
      }
      const [early, mid, late] = batches as [typeof batches[0], typeof batches[0], typeof batches[0]];
      const put = (batchId: string, locationId: string, packs: number, units = 0) =>
        applyMovement(tx, {
          tenantId: tenant.id, productId: p.id, batchId, locationId, kind: 'RECEIPT',
          quantity: packs * p.packSize + units, userId: store.id, note: 'Opening stock',
        });

      // Warehouse: the two later batches in bulk.
      await put(mid.id, warehouse.id, pick(i + 3, 8, 30));
      await put(late.id, warehouse.id, pick(i + 5, 10, 40));

      // Lekki: the earliest batch, healthy quantity.
      await put(early.id, lekki.id, pick(i + 11, 3, 8));

      // Ikeja: usually the earliest batch plus some of the next; every 7th product runs low.
      if (i % 7 === 3) {
        await put(early.id, ikeja.id, 0, Math.max(1, Math.floor(reorderLevel / 4)));
      } else {
        await put(early.id, ikeja.id, pick(i + 13, 2, 5));
        await put(mid.id, ikeja.id, pick(i + 17, 1, 4));
      }

      // A few batches already past expiry still sitting on a shelf.
      if (i % 41 === 5) {
        const expired = await tx.batch.create({
          data: { tenantId: tenant.id, productId: p.id, batchNumber: batchNumber(p.manufacturer, i, 9), expiryDate: new Date(`${addDays(today, -12)}T00:00:00Z`) },
        });
        await put(expired.id, lekki.id, 1);
      }
    }
    return 'created';
  });
}
