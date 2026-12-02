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
// ACR-07 roles. They are not tied to one branch.
const ACCOUNTANT = { email: 'accountant', fullName: 'Olivia Morgan', role: 'ACCOUNTANT' as const, locationId: null };
const COMMERCIAL = { email: 'commercial', fullName: 'James Mitchell', role: 'COMMERCIAL_MANAGER' as const, locationId: null };
const COURIER = { email: 'courier', fullName: 'Samuel Green', role: 'COURIER' as const, locationId: null };

/** Demos made before a seat existed get it on the next start, and the online catalogue (ACR-07). */
async function ensureDemoInvestor(prisma: PrismaService, tenantId: string, password: string) {
  await prisma.withTenant(tenantId, async (tx) => {
    const lekki = await tx.location.findFirst({ where: { name: { startsWith: 'Lekki' } } });
    for (const u of [
      INVESTOR,
      { ...LEKKI_PHARMACIST, locationId: lekki?.id ?? null },
      ACCOUNTANT,
      COMMERCIAL,
      COURIER,
    ]) {
      const email = `${u.email}@${DEMO_EMAIL_DOMAIN}`;
      if (await tx.user.findUnique({ where: { tenantId_email: { tenantId, email } } })) continue;
      await tx.user.create({ data: { ...u, tenantId, email, passwordHash: await argon2.hash(password) } });
    }
  });
  await seedCommerceDemo(prisma, tenantId);
  await seedShopDemo(prisma, tenantId);
}

/**
 * The online shop on the demo (P6): branches on the map for the nearest-branch
 * rule, and pay on delivery while no payment gateway is connected.
 */
export async function seedShopDemo(prisma: PrismaService, tenantId: string) {
  await prisma.withTenant(tenantId, async (tx) => {
    await tx.location.updateMany({ where: { name: 'Ikeja Branch', geoLat: null }, data: { geoLat: 6.6018, geoLng: 3.3515 } });
    await tx.location.updateMany({ where: { name: 'Lekki Branch', geoLat: null }, data: { geoLat: 6.4478, geoLng: 3.4723 } });
    await tx.location.updateMany({ where: { name: 'Central Warehouse', geoLat: null }, data: { geoLat: 6.5966, geoLng: 3.3578 } });
    if ((await tx.paymentProviderAccount.count()) === 0) {
      await tx.paymentProviderAccount.create({
        data: {
          tenantId,
          provider: 'MANUAL',
          displayName: 'Pay on delivery or collection',
          methods: ['cash', 'transfer', 'card'],
          settings: { instructions: 'Pay when your order arrives or when you collect it: cash, card or transfer.' },
          priority: 90,
        },
      });
    }
  });
}

/**
 * The demo's online catalogue: everything listed online and to wholesale
 * buyers, two controlled lines, and a wholesale base price list at 85% of the
 * pack price, five packs minimum. Skipped once a wholesale list exists.
 */
async function seedCommerceDemo(prisma: PrismaService, tenantId: string) {
  await prisma.withTenant(tenantId, async (tx) => {
    if (await tx.priceList.findFirst({ where: { channel: 'WHOLESALE', isBase: true } })) return;
    await tx.product.updateMany({ data: { visibleOnline: true, visibleWholesale: true } });
    await tx.product.updateMany({ where: { genericName: 'Tramadol' }, data: { drugClass: 'CONTROLLED' } });
    await tx.product.updateMany({ where: { genericName: 'Diazepam' }, data: { drugClass: 'PSYCHOTROPIC' } });
    const list = await tx.priceList.create({ data: { tenantId, channel: 'WHOLESALE', name: 'Wholesale prices' } });
    const products = await tx.product.findMany({ select: { id: true, packPriceKobo: true } });
    await tx.priceEntry.createMany({
      data: products.map((p) => ({
        tenantId,
        priceListId: list.id,
        productId: p.id,
        packPriceKobo: (p.packPriceKobo * 85n) / 100n || 1n,
        minPacks: 5,
      })),
    });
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
      ACCOUNTANT,
      COMMERCIAL,
      COURIER,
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
  await seedCommerceDemo(prisma, tenant.id);
  await seedShopDemo(prisma, tenant.id);
  return 'created';
}
