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

/** Cost as a percentage of the selling price, by category, so margins differ the way they do in a real pharmacy. */
const COST_PERCENT: Record<string, number> = {
  Antibiotic: 74, Antimalarial: 76, 'Pain and fever': 66, Vitamins: 60, Cardiovascular: 78, Diabetes: 80,
  'Cough and cold': 64, Digestive: 68, Skin: 62, 'First aid': 58, Devices: 82, Allergy: 67, Respiratory: 75,
  "Women's health": 70, "Men's health": 65, 'Eye and ear': 66, Antifungal: 69, Antiparasitic: 71, Hormones: 77, 'Nervous system': 76,
};

const INVESTOR = { email: 'investor', fullName: 'William Turner', role: 'INVESTOR' as const, locationId: null };
const LEKKI_PHARMACIST = { email: 'pharmacist.lekki', fullName: 'Charlotte Hughes', role: 'PHARMACIST' as const };

/** Demos made before the investor seat and the Lekki pharmacist existed get them on the next start. */
async function ensureDemoInvestor(prisma: PrismaService, tenantId: string, password: string) {
  await prisma.withTenant(tenantId, async (tx) => {
    const lekki = await tx.location.findFirst({ where: { name: { startsWith: 'Lekki' } } });
    for (const u of [INVESTOR, { ...LEKKI_PHARMACIST, locationId: lekki?.id ?? null }]) {
      const email = `${u.email}@${DEMO_EMAIL_DOMAIN}`;
      if (await tx.user.findUnique({ where: { tenantId_email: { tenantId, email } } })) continue;
      await tx.user.create({ data: { ...u, tenantId, email, passwordHash: await argon2.hash(password) } });
    }
  });
}

/**
 * Loads the demo chain: Demo Pharmacy Ltd, one Lagos warehouse, two branches,
 * one user per role and the demo catalogue. Does nothing if it already exists.
 */
export async function seedDemo(prisma: PrismaService, password: string): Promise<'created' | 'exists'> {
  const existing = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (existing) {
    await ensureDemoInvestor(prisma, existing.id, password);
    return 'exists';
  }

  const tenant = await prisma.tenant.create({ data: {
      slug: DEMO_TENANT_SLUG, name: 'Demo Pharmacy Ltd', currency: 'USD',
      phone: '+234 800 000 1000', email: 'hello@demo.pharmaplex.ng', address: 'Plot 12, Oregun Industrial Estate, Ikeja, Lagos',
      taxNumber: 'TIN 00000000-0001 (demo)', receiptHeader: 'Your neighbourhood pharmacy', receiptFooter: 'Thank you. Get well soon!\nKeep this receipt for returns.',
    } });
  const passwordHash = await argon2.hash(password);

  await prisma.withTenant(tenant.id, async (tx) => {
    const t = { tenantId: tenant.id };
    const warehouse = await tx.location.create({
      data: { ...t, name: 'Central Warehouse', kind: 'WAREHOUSE', city: 'Lagos', address: 'Plot 12, Oregun Industrial Estate, Ikeja', phone: '+234 800 000 1003', openingHours: 'Mon–Fri 7:00–17:00' },
    });
    const ikeja = await tx.location.create({
      data: { ...t, name: 'Ikeja Branch', kind: 'BRANCH', city: 'Lagos', address: '45 Allen Avenue, Ikeja', phone: '+234 800 000 1001', openingHours: 'Mon–Sat 8:00–21:00, Sun 12:00–18:00', suppliedById: warehouse.id },
    });
    const lekki = await tx.location.create({
      data: { ...t, name: 'Lekki Branch', kind: 'BRANCH', city: 'Lagos', address: '8 Admiralty Way, Lekki Phase 1', phone: '+234 800 000 1002', openingHours: 'Mon–Sun 8:00–22:00', suppliedById: warehouse.id },
    });

    const users = [
      { email: 'owner', fullName: 'Elizabeth Carter', role: 'OWNER' as const, locationId: null },
      { email: 'pharmacist', fullName: 'Thomas Bennett', role: 'PHARMACIST' as const, locationId: ikeja.id },
      { email: 'store', fullName: 'Michael Harris', role: 'STOREKEEPER' as const, locationId: warehouse.id },
      { email: 'cashier', fullName: 'Grace Walker', role: 'CASHIER' as const, locationId: ikeja.id },
      { email: 'cashier.lekki', fullName: 'Hannah Wright', role: 'CASHIER' as const, locationId: lekki.id },
      { ...LEKKI_PHARMACIST, locationId: lekki.id },
      INVESTOR,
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
        // Prices are in US dollars (the demo's currency); amounts are stored in cents.
        packPriceKobo: BigInt(Math.round(price * 100)),
        packCostKobo: (BigInt(Math.round(price * 100)) * BigInt(COST_PERCENT[category] ?? 72)) / 100n,
        sellLooseUnits: loose,
        vatExempt,
        prescriptionOnly: rx,
      })),
    });
    await tx.productCategory.createMany({
      data: [...new Set(DEMO_PRODUCTS.map((p) => p[4]))].map((name) => ({ ...t, name })),
    });
  });
  return 'created';
}
