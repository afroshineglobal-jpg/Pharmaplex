import { ConflictException } from '@nestjs/common';
import { toIsoDate } from './lagos-date';
import type { MovementKind } from '../generated/prisma/enums';
import type { TenantTx } from '../prisma/prisma.service';

export interface MovementInput {
  tenantId: string;
  productId: string;
  batchId: string;
  locationId: string;
  kind: MovementKind;
  /** Signed base units */
  quantity: number;
  userId: string;
  reason?: string | null;
  note?: string | null;
  reference?: string | null;
}

/**
 * The only way stock changes: append one ledger row and move the stock level
 * by the same amount, in the caller's transaction. The database refuses a
 * level below zero, so stock can never be oversold even under concurrency.
 */
export async function applyMovement(tx: TenantTx, m: MovementInput): Promise<void> {
  await tx.stockMovement.create({
    data: {
      tenantId: m.tenantId,
      productId: m.productId,
      batchId: m.batchId,
      locationId: m.locationId,
      kind: m.kind,
      quantity: m.quantity,
      userId: m.userId,
      reason: m.reason ?? null,
      note: m.note ?? null,
      reference: m.reference ?? null,
    },
  });
  try {
    if (m.quantity > 0) {
      await tx.$executeRaw`
        INSERT INTO stock_levels (tenant_id, batch_id, location_id, product_id, quantity, updated_at)
        VALUES (${m.tenantId}::uuid, ${m.batchId}::uuid, ${m.locationId}::uuid, ${m.productId}::uuid, ${m.quantity}, now())
        ON CONFLICT (batch_id, location_id)
        DO UPDATE SET quantity = stock_levels.quantity + EXCLUDED.quantity, updated_at = now()`;
    } else {
      // A decrease needs an existing level; the CHECK constraint stops it going below zero.
      const updated = await tx.$executeRaw`
        UPDATE stock_levels SET quantity = quantity + ${m.quantity}, updated_at = now()
        WHERE batch_id = ${m.batchId}::uuid AND location_id = ${m.locationId}::uuid`;
      if (updated === 0) throw new ConflictException('There is no stock of this batch at this location');
    }
  } catch (err) {
    if (String(err).includes('stock_levels_quantity_non_negative')) {
      throw new ConflictException('Not enough stock of this batch at this location');
    }
    throw err;
  }
}

/**
 * The batch with this number for this product, created if new. A batch number
 * already recorded with a different expiry is refused: it is almost always a
 * typing mistake, and one batch has one expiry date.
 */
export async function findOrCreateBatch(
  tx: TenantTx,
  b: { tenantId: string; productId: string; batchNumber: string; expiryDate: string },
) {
  const batchNumber = b.batchNumber.trim().toUpperCase();
  const existing = await tx.batch.findUnique({
    where: { tenantId_productId_batchNumber: { tenantId: b.tenantId, productId: b.productId, batchNumber } },
  });
  if (existing) {
    if (toIsoDate(existing.expiryDate) !== b.expiryDate) {
      throw new ConflictException(`Batch ${batchNumber} is already recorded with expiry ${toIsoDate(existing.expiryDate)}`);
    }
    return existing;
  }
  return tx.batch.create({
    data: { tenantId: b.tenantId, productId: b.productId, batchNumber, expiryDate: new Date(`${b.expiryDate}T00:00:00Z`) },
  });
}
