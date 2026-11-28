import * as argon2 from 'argon2';
import type { PrismaService } from '../prisma/prisma.service';
import { DEMO_PRODUCTS } from './products';

export const DEMO_TENANT_SLUG = 'demo-pharmacy';
export const DEMO_EMAIL_DOMAIN = 'demo.pharmaplex.ng';

/** EAN-13 barcode in the GS1 Nigeria range (615) with a valid check digit. */
export function demoBarcode(index: number): string {
  const body = `6159${String(900000 + index).padStart(8, '0')}`;
  const sum = [...body].reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return body + String((10 - (sum % 10)) % 10);
}

/**
 * Loads the demo chain: Demo Pharmacy Ltd, one Lagos warehouse, two branches,
 * one user per role and the demo catalogue. Does nothing if it already exists.
 */
export async function seedDemo(prisma: PrismaService, password: string): Promise<'created' | 'exists'> {
  const existing = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (existing) return 'exists';

  const tenant = await prisma.tenant.create({ data: { slug: DEMO_TENANT_SLUG, name: 'Demo Pharmacy Ltd' } });
  const passwordHash = await argon2.hash(password);

  await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const warehouse = await tx.location.create({
      data: { ...t, name: 'Central Warehouse', kind: 'WAREHOUSE', city: 'Lagos', address: 'Plot 12, Oregun Industrial Estate, Ikeja' },
    });
    const ikeja = await tx.location.create({
      data: { ...t, name: 'Ikeja Branch', kind: 'BRANCH', city: 'Lagos', address: '45 Allen Avenue, Ikeja' },
    });
    const lekki = await tx.location.create({
      data: { ...t, name: 'Lekki Branch', kind: 'BRANCH', city: 'Lagos', address: '8 Admiralty Way, Lekki Phase 1' },
    });

    const users = [
      { email: 'owner', fullName: 'Adaeze Okafor', role: 'OWNER' as const, locationId: null },
      { email: 'pharmacist', fullName: 'Tunde Bakare', role: 'PHARMACIST' as const, locationId: ikeja.id },
      { email: 'store', fullName: 'Ibrahim Musa', role: 'STOREKEEPER' as const, locationId: warehouse.id },
      { email: 'cashier', fullName: 'Grace Eze', role: 'CASHIER' as const, locationId: ikeja.id },
      { email: 'cashier.lekki', fullName: 'Blessing Udo', role: 'CASHIER' as const, locationId: lekki.id },
    ];
    await tx.user.createMany({
      data: users.map((u) => ({ ...t, ...u, email: `${u.email}@${DEMO_EMAIL_DOMAIN}`, passwordHash })),
    });

    await tx.product.createMany({
      data: DEMO_PRODUCTS.map(([name, generic, strength, form, category, manufacturer, unit, packSize, price, rx, loose, vatExempt], i) => ({
        ...t,
        sku: `PX-${String(i + 1).padStart(4, '0')}`,
        name: strength ? `${name} ${strength}` : name,
        genericName: generic,
        strength,
        dosageForm: form,
        category,
        manufacturer,
        nafdacNumber: `DEMO-${String((i * 37) % 100).padStart(2, '0')}-${String(1000 + i * 7)}`,
        barcode: demoBarcode(i + 1),
        unitName: unit,
        packSize,
        packPriceKobo: BigInt(price) * 100n,
        packCostKobo: (BigInt(price) * 100n * 72n) / 100n,
        sellLooseUnits: loose,
        vatExempt,
        prescriptionOnly: rx,
      })),
    });
  });
  return 'created';
}
