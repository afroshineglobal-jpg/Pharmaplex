import { defaultPermissions } from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { ProcurementService } from '../procurement/procurement.service';
import type { PrismaService } from '../prisma/prisma.service';
import { addDays, lagosToday } from '../stock/lagos-date';
import { DEMO_EMAIL_DOMAIN, DEMO_TENANT_SLUG } from './seed-demo';

/** Made-up suppliers; phone numbers and emails are not real. */
const SUPPLIERS = [
  { name: 'Marina Pharma Distributors Ltd', contactName: 'Robert King', city: 'Lagos', address: '14 Broad Street, Lagos Island', leadTimeDays: 2, paymentTermsDays: 30,
    categories: ['Antibiotic', 'Antifungal', 'Antiparasitic'] },
  { name: 'Eko Health Supplies Ltd', contactName: 'Margaret Scott', city: 'Lagos', address: '7 Creek Road, Apapa', leadTimeDays: 2, paymentTermsDays: 21,
    categories: ['Pain and fever', 'Cough and cold', 'Allergy'] },
  { name: 'Oregun Medical Wholesale', contactName: 'Peter Green', city: 'Lagos', address: '3 Kudirat Abiola Way, Oregun', leadTimeDays: 1, paymentTermsDays: 14,
    categories: ['Vitamins', 'First aid', 'Devices', 'Skin'] },
  { name: 'Unity Cardio and Diabetes Distributors', contactName: 'Susan Baker', city: 'Ibadan', address: '22 Ring Road, Ibadan', leadTimeDays: 4, paymentTermsDays: 45,
    categories: ['Cardiovascular', 'Diabetes', 'Hormones', 'Nervous system', 'Respiratory'] },
  { name: 'Savannah Pharma Depot', contactName: 'David Adams', city: 'Kano', address: '9 Bompai Road, Kano', leadTimeDays: 6, paymentTermsDays: 30,
    categories: ['Antimalarial', 'Digestive'] },
  { name: 'Harmony Family Health Ltd', contactName: 'Helen Nelson', city: 'Abuja', address: '5 Aminu Kano Crescent, Wuse 2', leadTimeDays: 5, paymentTermsDays: 30,
    categories: ["Women's health", "Men's health", 'Eye and ear'] },
];

const day = (iso: string) => new Date(`${iso}T09:30:00+01:00`);

/**
 * Demo suppliers, each product's usual supplier, and a few purchase orders in
 * every state: one fully received, one partly received, one sent and one draft
 * for the Ikeja branch built from reorder suggestions. Goes through the same
 * service the API uses, so stock and goods received notes are real. Runs once,
 * when the demo tenant has no suppliers yet.
 */
export async function seedDemoProcurement(prisma: PrismaService): Promise<'created' | 'exists' | 'no-tenant'> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (!tenant) return 'no-tenant';
  const today = lagosToday();

  const setup = await prisma.withTenant(tenant.id, async (tx) => {
    if ((await tx.supplier.count()) > 0) return null;
    const suppliers = [];
    for (const [i, { categories, ...s }] of SUPPLIERS.entries()) {
      const row = await tx.supplier.create({
        data: { ...s, tenantId: tenant.id, phone: `+234 800 000 00${String(i + 1).padStart(2, '0')}`, email: `orders${i + 1}@supplier.example` },
      });
      await tx.product.updateMany({ where: { category: { in: categories } }, data: { preferredSupplierId: row.id } });
      suppliers.push(row);
    }
    const user = (u: string) => tx.user.findUniqueOrThrow({ where: { tenantId_email: { tenantId: tenant.id, email: `${u}@${DEMO_EMAIL_DOMAIN}` } } });
    const owner = await user('owner');
    const store = await user('store');
    const locations = await tx.location.findMany();
    const products = await tx.product.findMany({ orderBy: { sku: 'asc' } });
    return { suppliers, owner, store, locations, products };
  });
  if (!setup) return 'exists';

  const { suppliers, owner, store, locations, products } = setup;
  const warehouse = locations.find((l) => l.kind === 'WAREHOUSE')!;
  const ikeja = locations.find((l) => l.name.startsWith('Ikeja'))!;
  const asOwner: AuthContext = { userId: owner.id, tenantId: tenant.id, role: 'OWNER', locationId: null, permissions: defaultPermissions('OWNER') };
  const asStore: AuthContext = { userId: store.id, tenantId: tenant.id, role: 'STOREKEEPER', locationId: store.locationId, permissions: defaultPermissions('STOREKEEPER') };
  const service = new ProcurementService(prisma);
  const from = (supplierIndex: number, n: number, offset = 0) =>
    products.filter((p) => p.preferredSupplierId === suppliers[supplierIndex]!.id).slice(offset, offset + n);
  const backdate = (id: string, created: string, sent?: string) =>
    prisma.withTenant(tenant.id, (tx) =>
      tx.purchaseOrder.update({ where: { id }, data: { createdAt: day(created), ...(sent ? { sentAt: day(sent) } : {}) } }),
    );
  let lot = 0;
  const batchNo = (sku: string) => `${sku.replace(/[^A-Z0-9]/gi, '').slice(-4)}L${String(7301 + lot++)}`;

  // 1. Fully received two weeks ago.
  const po1 = await service.createOrder(asOwner, {
    supplierId: suppliers[0]!.id, locationId: warehouse.id, note: 'Monthly antibiotics restock',
    lines: from(0, 5).map((p, i) => ({ productId: p.id, packs: 10 + i * 4 })),
  });
  await service.sendOrder(asOwner, po1.id);
  await service.receiveGoods(asStore, po1.id, {
    supplierInvoice: 'MPD/INV/24811',
    lines: po1.lines.map((l, i) => ({ lineId: l.id, batchNumber: batchNo(l.sku), expiryDate: addDays(today, 400 + i * 30), packs: l.orderedPacks })),
  });
  await backdate(po1.id, addDays(today, -16), addDays(today, -16));

  // 2. Partly received: the supplier delivered half and owes the rest.
  const po2 = await service.createOrder(asOwner, {
    supplierId: suppliers[4]!.id, locationId: warehouse.id, note: 'Rainy season antimalarial stock',
    lines: from(4, 4).map((p, i) => ({ productId: p.id, packs: 20 + i * 5 })),
  });
  await service.sendOrder(asOwner, po2.id);
  await service.receiveGoods(asStore, po2.id, {
    supplierInvoice: 'SPD-0932',
    note: 'Rest to follow on the next truck from Kano',
    lines: po2.lines.slice(0, 2).map((l, i) => ({ lineId: l.id, batchNumber: batchNo(l.sku), expiryDate: addDays(today, 540 + i * 20), packs: l.orderedPacks }))
      .concat([{ lineId: po2.lines[2]!.id, batchNumber: batchNo(po2.lines[2]!.sku), expiryDate: addDays(today, 500), packs: Math.floor(po2.lines[2]!.orderedPacks / 2) }]),
  });
  await backdate(po2.id, addDays(today, -6), addDays(today, -6));

  // 3. Sent yesterday, arriving soon.
  const po3 = await service.createOrder(asOwner, {
    supplierId: suppliers[3]!.id, locationId: warehouse.id,
    lines: from(3, 6).map((p, i) => ({ productId: p.id, packs: 6 + (i % 3) * 3 })),
  });
  await service.sendOrder(asOwner, po3.id);
  await backdate(po3.id, addDays(today, -1), addDays(today, -1));

  // 4. Drafts for the Ikeja branch from its reorder suggestions (only for the two Lagos suppliers, so some remain to try).
  const suggestions = await service.suggestions(asOwner, ikeja.id);
  const lagosSuppliers = new Set([suppliers[1]!.id, suppliers[2]!.id]);
  const picked = suggestions.filter((s) => s.supplierId && lagosSuppliers.has(s.supplierId));
  if (picked.length) {
    await service.ordersFromSuggestions(asOwner, {
      locationId: ikeja.id, items: picked.map((s) => ({ productId: s.productId, packs: s.suggestedPacks })),
    });
  }
  return 'created';
}
