import { defaultPermissions } from '@pharmaplex/contracts';
import { DEFAULT_LOYALTY, pointsEarned, priceLine } from '@pharmaplex/domain';
import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../auth/auth.types';
import { EventsService } from '../events/events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { receiptPrefix, SalesService } from '../sales/sales.service';
import { addDays, lagosToday } from '../stock/lagos-date';
import { DEMO_EMAIL_DOMAIN, DEMO_TENANT_SLUG } from './seed-demo';

export const HISTORY_DAYS = 90;

/** Small seeded random number generator, so the demo history is the same every time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Busier categories sell more often. */
const CATEGORY_WEIGHT: Record<string, number> = {
  'Pain and fever': 6, Antimalarial: 6, Antibiotic: 4, Vitamins: 4, 'Cough and cold': 3, Digestive: 3, 'First aid': 2,
  Allergy: 2, Cardiovascular: 2, Diabetes: 2,
};
/** Saturday is the busiest day, Sunday the quietest (Sunday = 0). */
const WEEKDAY = [0.55, 0.95, 0.9, 0.95, 1.0, 1.15, 1.3];

const lagosTime = (date: string, minutes: number) =>
  new Date(new Date(`${date}T00:00:00+01:00`).getTime() + minutes * 60_000);

/**
 * Demo sales: 90 days of history brought in "from the old system" (totals by
 * product, no batch detail, so the stock ledger is not touched), growing over
 * the period, plus today's sales made through the real till logic, so they
 * take stock by batch and show in each batch's history. Runs once, when the
 * demo tenant has no sales yet.
 */
export async function seedDemoSales(prisma: PrismaService, now = new Date()): Promise<'created' | 'exists' | 'no-tenant'> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (!tenant) return 'no-tenant';
  const today = lagosToday(now);
  const random = rng(20261128);

  const setup = await prisma.withTenant(tenant.id, async (tx) => {
    if ((await tx.sale.count()) > 0) return null;
    const branches = await tx.location.findMany({ where: { kind: 'BRANCH' }, orderBy: { name: 'asc' } });
    const ikeja = branches.find((b) => b.name.startsWith('Ikeja'))!;
    const lekki = branches.find((b) => b.name.startsWith('Lekki'))!;
    const cashierEmail = `cashier@${DEMO_EMAIL_DOMAIN}`;
    const lekkiEmail = `cashier.lekki@${DEMO_EMAIL_DOMAIN}`;
    const ikejaCashier = await tx.user.findUniqueOrThrow({ where: { tenantId_email: { tenantId: tenant.id, email: cashierEmail } } });
    const lekkiCashier = (await tx.user.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email: lekkiEmail } } }))
      ?? await tx.user.create({
        data: { tenantId: tenant.id, email: lekkiEmail, fullName: 'Hannah Wright', role: 'CASHIER', locationId: lekki.id, passwordHash: ikejaCashier.passwordHash },
      });
    const products = await tx.product.findMany({ where: { active: true }, orderBy: { sku: 'asc' } });
    const customers = await tx.customer.findMany({ orderBy: { phone: 'asc' } });
    return { ikeja, lekki, ikejaCashier, lekkiCashier, products, customers };
  });
  if (!setup) return 'exists';
  const { ikeja, lekki, ikejaCashier, lekkiCashier, products, customers } = setup;

  // Weighted product picker.
  const weights = products.map((p) => CATEGORY_WEIGHT[p.category] ?? 1);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const pickProduct = () => {
    let r = random() * totalWeight;
    for (const [i, w] of weights.entries()) if ((r -= w) <= 0) return products[i]!;
    return products[products.length - 1]!;
  };
  const pickQuantity = (p: (typeof products)[number]) => {
    if (p.sellLooseUnits && p.packSize > 1 && random() < 0.45) return Math.max(1, Math.floor(random() * Math.min(p.packSize, 12)) + 1);
    return p.packSize * (random() < 0.8 ? 1 : 2);
  };
  const pickPayment = (total: bigint) => {
    const r = random();
    if (r < 0.5) {
      const cash = ((total + 499n) / 500n) * 500n; // rounded up to the next $5
      return [{ method: 'CASH' as const, amountKobo: cash }];
    }
    if (r < 0.85) return [{ method: 'TRANSFER' as const, amountKobo: total }];
    return [{ method: 'CARD' as const, amountKobo: total }];
  };

  // ---- 1. History ----
  const branches = [
    { location: ikeja, cashier: ikejaCashier, base: 34 },
    { location: lekki, cashier: lekkiCashier, base: 26 },
  ];
  const sales: object[] = [];
  const lines: object[] = [];
  const payments: object[] = [];
  const points: object[] = [];
  const counters = new Map<string, number>();
  for (let d = HISTORY_DAYS; d >= 1; d--) {
    const date = addDays(today, -d);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const growth = 0.8 + 0.4 * ((HISTORY_DAYS - d) / HISTORY_DAYS); // about +50% over the period
    for (const b of branches) {
      const count = Math.round(b.base * WEEKDAY[weekday]! * growth * (0.85 + random() * 0.3));
      const times = Array.from({ length: count }, () => 8 * 60 + Math.floor(random() * 13 * 60)).sort((x, y) => x - y);
      for (const minute of times) {
        const prefix = receiptPrefix(b.location.name);
        const n = (counters.get(prefix) ?? 0) + 1;
        counters.set(prefix, n);
        const saleId = randomUUID();
        const chosen = new Map<string, (typeof products)[number]>();
        const lineCount = random() < 0.55 ? 1 : random() < 0.75 ? 2 : 3;
        while (chosen.size < lineCount) {
          const p = pickProduct();
          chosen.set(p.id, p);
        }
        let subtotal = 0n, vat = 0n, cost = 0n;
        for (const p of chosen.values()) {
          const quantity = pickQuantity(p);
          const price = priceLine({ quantity, ...p });
          subtotal += price.amountKobo; vat += price.vatKobo; cost += price.costKobo;
          lines.push({ tenantId: tenant.id, saleId, productId: p.id, batchId: null, quantity, amountKobo: price.amountKobo, vatKobo: price.vatKobo, costKobo: price.costKobo });
        }
        const total = subtotal + vat;
        const pay = pickPayment(total);
        const paid = pay.reduce((t, p) => t + p.amountKobo, 0n);
        // About one sale in sixteen is to a regular who gave their phone number, and earned points.
        const customer = customers.length && random() < 0.06 ? customers[Math.floor(random() * customers.length)]! : null;
        const earned = customer ? pointsEarned(total, DEFAULT_LOYALTY) : 0;
        if (customer && earned) {
          points.push({ tenantId: tenant.id, customerId: customer.id, saleId, kind: 'EARN', points: earned, note: `Earned on sale ${prefix}-${String(n).padStart(6, '0')}`, createdById: b.cashier.id, createdAt: lagosTime(date, minute) });
        }
        sales.push({
          customerId: customer?.id ?? null, pointsEarned: earned,
          id: saleId, tenantId: tenant.id, number: `${prefix}-${String(n).padStart(6, '0')}`, locationId: b.location.id,
          cashierId: b.cashier.id, source: 'IMPORT', subtotalKobo: subtotal, vatKobo: vat, totalKobo: total, costKobo: cost,
          changeKobo: paid - total, soldAt: lagosTime(date, minute),
        });
        for (const p of pay) payments.push({ tenantId: tenant.id, saleId, method: p.method, amountKobo: p.amountKobo });
      }
    }
  }
  const CHUNK = 2000;
  await prisma.withTenant(tenant.id, async (tx) => {
    for (let i = 0; i < sales.length; i += CHUNK) await tx.sale.createMany({ data: sales.slice(i, i + CHUNK) as never });
    for (let i = 0; i < lines.length; i += CHUNK) await tx.saleLine.createMany({ data: lines.slice(i, i + CHUNK) as never });
    for (let i = 0; i < payments.length; i += CHUNK) await tx.salePayment.createMany({ data: payments.slice(i, i + CHUNK) as never });
    for (let i = 0; i < points.length; i += CHUNK) await tx.loyaltyEntry.createMany({ data: points.slice(i, i + CHUNK) as never });
  }, { timeout: 120_000 });

  // ---- 2. Today, through the till ----
  const service = new SalesService(prisma, new EventsService());
  const nowMinutes = Math.floor((now.getTime() - new Date(`${today}T00:00:00+01:00`).getTime()) / 60_000);
  const open = 8 * 60;
  const until = Math.max(nowMinutes - 5, open + 30);
  for (const b of branches) {
    const auth: AuthContext = { userId: b.cashier.id, tenantId: tenant.id, role: 'CASHIER', locationId: b.location.id, permissions: defaultPermissions('CASHIER') };
    // Each cashier opened a shift this morning with a $50 float; it stays open for the demo.
    await prisma.withTenant(tenant.id, (tx) =>
      tx.shift.create({
        data: { tenantId: tenant.id, locationId: b.location.id, cashierId: b.cashier.id, openingFloatKobo: 5_000n, openedAt: lagosTime(today, open - 10) },
      }),
    );
    const sold = Math.round(b.base * 1.2 * Math.min(1, (until - open) / (13 * 60)));
    for (let i = 0; i < sold; i++) {
      const minute = Math.min(open + Math.floor(((until - open) * (i + random())) / sold), nowMinutes > open ? nowMinutes - 1 : open + 29);
      const items = new Map<string, number>();
      const lineCount = random() < 0.6 ? 1 : 2;
      while (items.size < lineCount) {
        const p = pickProduct();
        // Prescription-only items need a prescription on file; the demo's morning sales are over-the-counter.
        if (!p.prescriptionOnly) items.set(p.id, pickQuantity(p));
      }
      const priced = [...items].map(([id, quantity]) => priceLine({ quantity, ...products.find((p) => p.id === id)! }));
      const total = priced.reduce((t, x) => t + x.amountKobo + x.vatKobo, 0n);
      try {
        await service.create(auth, {
          id: randomUUID(), locationId: b.location.id, soldAt: lagosTime(today, minute).toISOString(),
          lines: [...items].map(([productId, quantity]) => ({ productId, quantity })),
          payments: pickPayment(total).map((p) => ({ method: p.method, amountKobo: p.amountKobo.toString() })),
        });
      } catch {
        // Not enough of one product left on this branch's shelf: skip that customer.
      }
    }
  }
  return 'created';
}
