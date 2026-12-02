import type { PrismaService } from '../prisma/prisma.service';
import { DEMO_TENANT_SLUG, seedDemo, seedShopDemo } from './seed-demo';
import { seedDemoProcurement } from './seed-procurement';
import { seedDemoSales } from './seed-sales';
import { seedDemoShelves } from './seed-shelves';
import { seedDemoLoyalty } from './seed-loyalty';
import { seedDemoProductInfo } from './product-info';
import { seedDemoStock } from './seed-stock';

/** Children before parents, so nothing points at a deleted row. */
const TABLES = [
  'integration.idempotency_keys', 'integration.outbox',
  'rx.prescription_reviews', 'ordering.order_status_history', 'ordering.order_lines', 'ordering.orders',
  'ordering.order_number_series', 'rx.prescription_uploads',
  'payment.webhook_receipts', 'payment.payment_intents', 'notify.messages',
  'payment.provider_accounts', 'notify.provider_accounts',
  'party.channel_identities', 'party.otp_challenges', 'party.addresses',
  'inventory.reservation_lines', 'inventory.stock_reservations', 'pricing.price_entries', 'pricing.price_lists',
  'discount_redemptions', 'loyalty_entries', 'sale_payments', 'sale_lines', 'sales', 'shifts',
  'prescription_files', 'prescriptions', 'discount_codes', 'customers', 'loyalty_settings',
  'goods_receipt_lines', 'goods_receipts', 'purchase_order_lines', 'purchase_orders',
  'product_images', 'product_placements', 'shelves', 'supplier_prices',
  'stock_movements', 'stock_levels', 'batches', 'products', 'product_categories', 'suppliers', 'users', 'roles', 'locations',
] as const;

/**
 * Wipes the demo company and loads it again from scratch: catalogue, opening
 * stock, suppliers and orders, 90 days of sales. Only ever touches the demo
 * tenant. Runs as the database owner, because the app role may not delete
 * ledger rows.
 */
export async function resetDemo(prisma: PrismaService, password: string): Promise<void> {
  // SMS and payment gateways the owner connected survive a reset (keys stay encrypted).
  let gateways: { sms: Record<string, unknown>[]; pay: Record<string, unknown>[] } = { sms: [], pay: [] };
  await prisma.$transaction(async (tx) => {
    // One reset at a time.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pharmaplex.reset-demo'))`;
    const tenant = await tx.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
    if (!tenant) return;
    gateways = {
      sms: await tx.notifyProviderAccount.findMany({ where: { tenantId: tenant.id } }),
      pay: await tx.paymentProviderAccount.findMany({ where: { tenantId: tenant.id } }),
    };
    for (const table of TABLES) await tx.$executeRawUnsafe(`DELETE FROM ${table} WHERE tenant_id = $1::uuid`, tenant.id);
    await tx.tenant.delete({ where: { id: tenant.id } });
  }, { timeout: 60_000 });
  await seedDemo(prisma, password);
  const fresh = await prisma.tenant.findUniqueOrThrow({ where: { slug: DEMO_TENANT_SLUG } });
  const moved = (rows: Record<string, unknown>[]) =>
    rows.map((r) => ({ ...r, tenantId: fresh.id, settings: r.settings ?? {} })) as never[];
  if (gateways.sms.length) await prisma.notifyProviderAccount.createMany({ data: moved(gateways.sms), skipDuplicates: true });
  if (gateways.pay.length) {
    // The demo's own pay-on-delivery account is made again by the seed.
    await prisma.paymentProviderAccount.deleteMany({ where: { tenantId: fresh.id } });
    await prisma.paymentProviderAccount.createMany({ data: moved(gateways.pay), skipDuplicates: true });
    await seedShopDemo(prisma, fresh.id);
  }
  await seedDemoStock(prisma);
  await seedDemoProcurement(prisma);
  await seedDemoShelves(prisma);
  await seedDemoLoyalty(prisma);
  await seedDemoProductInfo(prisma);
  await seedDemoSales(prisma);
  // Thousands of rows were just deleted and loaded again. Refresh the planner's
  // statistics now rather than waiting for autovacuum, or reports such as the
  // investor overview can pick a very slow plan for a while after a reset.
  await prisma.$executeRawUnsafe('ANALYZE');
}
