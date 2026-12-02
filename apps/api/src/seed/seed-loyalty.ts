import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import { addDays, lagosToday } from '../stock/lagos-date';
import { DEMO_TENANT_SLUG } from './seed-demo';

/**
 * Demo customers. The phone numbers use the 0700 000 0xxx range so they are
 * plainly made up; names are common Nigerian names, not real people.
 */
export const DEMO_CUSTOMERS: [name: string, phone: string, welcomePoints: number][] = [
  ['Olivia Johnson', '+2347000000101', 1250],
  ['James Wilson', '+2347000000102', 300],
  ['Amelia Brown', '+2347000000103', 820],
  ['Oliver Taylor', '+2347000000104', 0],
  ['Sophie Anderson', '+2347000000105', 2100],
  ['Henry Thomas', '+2347000000106', 150],
  ['Emily Clarke', '+2347000000107', 640],
  ['George Robinson', '+2347000000108', 0],
  ['Isabella Lewis', '+2347000000109', 980],
  ['Jack Walker', '+2347000000110', 75],
  ['Lucy Hall', '+2347000000111', 410],
  ['Edward Young', '+2347000000112', 1500],
];

/** A one-page PDF with a few lines of text, standing in for a scanned prescription. */
export function demoPrescriptionPdf(lines: string[]): Buffer {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = ['BT /F1 13 Tf 60 760 Td 18 TL', ...lines.map((l) => `(${esc(l)}) '`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/**
 * Loads the demo's customers, welcome points, discount codes and one
 * prescription on file. Runs once, when the demo has no customers.
 */
export async function seedDemoLoyalty(prisma: PrismaService): Promise<'created' | 'exists' | 'no-tenant'> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (!tenant) return 'no-tenant';
  const today = lagosToday();
  return prisma.withTenant(tenant.id, async (tx) => {
    if ((await tx.customer.count()) > 0) return 'exists' as const;
    const t = { tenantId: tenant.id };
    const owner = await tx.user.findFirstOrThrow({ where: { role: 'OWNER' } });
    const ikeja = await tx.location.findFirstOrThrow({ where: { name: { startsWith: 'Ikeja' } } });
    const lekki = await tx.location.findFirstOrThrow({ where: { name: { startsWith: 'Lekki' } } });
    const pharmacist = await tx.user.findFirstOrThrow({ where: { role: 'PHARMACIST', locationId: ikeja.id } });

    const customers = [];
    for (const [i, [fullName, phone, points]] of DEMO_CUSTOMERS.entries()) {
      const c = await tx.customer.create({ data: { ...t, fullName, phone, firstLocationId: i % 3 === 2 ? lekki.id : ikeja.id } });
      customers.push(c);
      if (points) await tx.loyaltyEntry.create({ data: { ...t, customerId: c.id, kind: 'ADJUST', points, note: 'Points carried over from the old loyalty card', createdById: owner.id } });
    }

    // Loyalty in dollars: one point per $1 spent, a point is worth 1 cent, spend from 500 points ($5).
    await tx.loyaltySettings.upsert({
      where: { tenantId: tenant.id },
      create: { ...t, earnEveryKobo: 100n, pointValueKobo: 1n, minRedeemPoints: 500 },
      update: { earnEveryKobo: 100n, pointValueKobo: 1n, minRedeemPoints: 500 },
    });

    const antimalarials = await tx.product.findMany({ where: { category: 'Antimalarial', prescriptionOnly: false }, select: { id: true } });
    const code = (c: { code: string; description: string; kind: 'PERCENT' | 'FIXED'; percentBps?: number; amountKobo?: bigint; maxDiscountKobo?: bigint;
      minSpendKobo?: bigint; startsOn?: string; endsOn?: string; maxUses?: number; maxUsesPerCustomer?: number; productIds?: string[]; locationIds?: string[] }) => ({
      ...t, code: c.code, description: c.description, kind: c.kind, percentBps: c.percentBps ?? null, amountKobo: c.amountKobo ?? null,
      maxDiscountKobo: c.maxDiscountKobo ?? null, minSpendKobo: c.minSpendKobo ?? 0n,
      startsOn: c.startsOn ? new Date(`${c.startsOn}T00:00:00Z`) : null, endsOn: c.endsOn ? new Date(`${c.endsOn}T00:00:00Z`) : null,
      maxUses: c.maxUses ?? null, maxUsesPerCustomer: c.maxUsesPerCustomer ?? null,
      productIds: c.productIds ?? [], locationIds: c.locationIds ?? [], createdById: owner.id,
    });
    await tx.discountCode.createMany({
      data: [
        code({ code: 'WELCOME10', description: '10% off a first visit, up to $5', kind: 'PERCENT', percentBps: 1000, maxDiscountKobo: 500n, maxUsesPerCustomer: 1 }),
        code({ code: 'SAVE5', description: '$5 off when you spend $25', kind: 'FIXED', amountKobo: 500n, minSpendKobo: 2_500n, endsOn: addDays(today, 60) }),
        code({ code: 'MALARIA15', description: '15% off antimalarials this rainy season', kind: 'PERCENT', percentBps: 1500, productIds: antimalarials.map((p) => p.id), endsOn: addDays(today, 30) }),
        code({ code: 'LEKKI3', description: '$3 off at our Lekki branch, first 50 customers', kind: 'FIXED', amountKobo: 300n, minSpendKobo: 2_000n, maxUses: 50, locationIds: [lekki.id] }),
        code({ code: 'XMAS2026', description: '5% off over the festive season', kind: 'PERCENT', percentBps: 500, startsOn: '2026-12-15', endsOn: '2027-01-06' }),
      ],
    });

    // A prescription on file for repeat sales, so the demo can sell against it.
    // The prescription-only antibiotic Ikeja holds most of, in whole packs, so the demo can sell it.
    const [best] = await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT p.id, p.name FROM products p JOIN stock_levels l ON l.product_id = p.id AND l.location_id = ${ikeja.id}::uuid
      WHERE p.prescription_only AND p.category = 'Antibiotic'
      GROUP BY p.id HAVING SUM(l.quantity) >= 2 * p.pack_size ORDER BY SUM(l.quantity)::float / p.pack_size DESC LIMIT 1`;
    const augmentin = best ?? null;
    if (augmentin) {
      const id = randomUUID();
      await tx.prescription.create({
        data: {
          id, ...t, customerId: customers[0]!.id, locationId: ikeja.id, kind: 'UPLOAD', prescriber: 'Dr K. Olatunji', facility: 'Ikeja Family Clinic (demo)',
          issuedOn: new Date(`${addDays(today, -3)}T00:00:00Z`), validUntil: new Date(`${addDays(today, 27)}T00:00:00Z`),
          productIds: [augmentin.id], approvedById: pharmacist.id, recordedById: pharmacist.id,
        },
      });
      const pdf = demoPrescriptionPdf([
        'Ikeja Family Clinic (DEMO - not a real prescription)', '', `Patient: ${customers[0]!.fullName}`, `Date: ${addDays(today, -3)}`, '',
        `Rx  ${augmentin.name}`, '    As directed, complete the course', '', 'Dr K. Olatunji',
      ]);
      await tx.prescriptionFile.create({ data: { prescriptionId: id, ...t, mime: 'application/pdf', data: new Uint8Array(pdf) } });
      await tx.prescription.update({ where: { id }, data: { fileMime: 'application/pdf', fileSize: pdf.length } });
    }
    return 'created' as const;
  });
}
