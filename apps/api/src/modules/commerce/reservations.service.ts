import { Injectable } from '@nestjs/common';
import type { AvailabilityRow, HoldStock, ReleaseStock, ReservationDto } from '@pharmaplex/contracts';
import { holdStockSchema } from '@pharmaplex/contracts';
import type { TenantTx } from '@pharmaplex/db';
import { availableToSell, canMoveReservation, type ReservationState } from '@pharmaplex/domain';
import { RequestContext } from '@pharmaplex/platform';
import { TenantDb } from '../../platform/db/tenant-db';
import { AppError } from '../../platform/http/app-error';

/**
 * Stock reservations (ACR-07 workflow 5; inventory.stock_reservations).
 * Available to sell = on hand in unexpired batches − HELD (not yet expired)
 * − FIRM. Holding takes a per-product advisory lock, so two baskets cannot
 * both take the last pack.
 */
@Injectable()
export class ReservationsService {
  constructor(private readonly db: TenantDb) {}

  hold(raw: HoldStock): Promise<ReservationDto> {
    const input = holdStockSchema.parse(raw);
    const ctx = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      inScope(input.locationId);
      return dto(await holdIn(tx, ctx.tenantId, input, ctx.userId));
    });
  }

  /** Paid or approved: the hold no longer expires. */
  firm(id: string): Promise<ReservationDto> {
    return this.move(id, 'FIRM', async (_tx, r) => {
      if (r.state === 'HELD' && r.expiresAt && r.expiresAt <= new Date()) {
        throw AppError.conflict('RESERVATION_EXPIRED', 'This hold has expired; hold the stock again');
      }
      return { firmedAt: new Date(), expiresAt: null };
    });
  }

  release(id: string, input: ReleaseStock): Promise<ReservationDto> {
    return this.move(id, 'RELEASED', async () => ({
      releasedReason: input.reason ?? 'CANCELLED',
      closedAt: new Date(),
    }));
  }

  /**
   * The stock left with a sale or dispatch. Called inside the transaction that
   * writes the stock movement (P6 orders, P7 dispatch), so on hand and the
   * reservation change together.
   */
  consume(id: string): Promise<ReservationDto> {
    return this.move(id, 'CONSUMED', async () => ({ closedAt: new Date() }));
  }

  list(filter: { locationId?: string; open?: boolean; sourceRef?: string }): Promise<ReservationDto[]> {
    const ctx = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      await expireDue(tx);
      const rows = await tx.stockReservation.findMany({
        where: {
          ...(ctx.locationId
            ? { locationId: ctx.locationId }
            : filter.locationId
              ? { locationId: filter.locationId }
              : {}),
          ...(filter.open ? { state: { in: ['HELD', 'FIRM'] } } : {}),
          ...(filter.sourceRef ? { sourceRef: filter.sourceRef } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: INCLUDE,
      });
      return rows.map(dto);
    });
  }

  availability(locationId: string, productIds: string[]): Promise<AvailabilityRow[]> {
    return this.db.read(async (tx) => {
      inScope(locationId);
      return [...(await availability(tx, locationId, productIds)).values()];
    });
  }

  /** Marks every HELD reservation past its time EXPIRED. Returns how many. */
  expireDue(): Promise<number> {
    return this.db.run((tx) => expireDue(tx));
  }

  private move(
    id: string,
    to: ReservationState,
    patch: (tx: TenantTx, r: { state: ReservationState; expiresAt: Date | null }) => Promise<object>,
  ): Promise<ReservationDto> {
    return this.db.run(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM inventory.stock_reservations WHERE id = ${id}::uuid FOR UPDATE`;
      const r = locked ? await tx.stockReservation.findUnique({ where: { id } }) : null;
      if (!r) throw AppError.notFound('Reservation not found');
      inScope(r.locationId);
      if (!canMoveReservation(r.state, to)) {
        throw AppError.conflict('RESERVATION_STATE', `This reservation is ${r.state.toLowerCase()}`);
      }
      const data = await patch(tx, r);
      const updated = await tx.stockReservation.update({
        where: { id },
        data: { state: to, ...data },
        include: INCLUDE,
      });
      return dto(updated);
    });
  }
}

const INCLUDE = { location: true, lines: { include: { product: true } } } as const;

/**
 * Holds stock in the caller's transaction (staff screens, and online orders,
 * which have no signed-in staff member). Throws INSUFFICIENT_STOCK with the
 * short lines.
 */
export async function holdIn(
  tx: TenantTx,
  tenantId: string,
  input: ReturnType<typeof holdStockSchema.parse>,
  createdBy: string | null,
) {
  const location = await tx.location.findUnique({ where: { id: input.locationId } });
  if (!location || !location.active) throw AppError.notFound('Location not found');
  await expireDue(tx);
  const lines = [...input.lines].sort((a, b) => a.productId.localeCompare(b.productId));
  for (const l of lines) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`res:${input.locationId}:${l.productId}`}, 0))`;
  }
  const avail = await availability(
    tx,
    input.locationId,
    lines.map((l) => l.productId),
  );
  const short = lines
    .map((l) => ({ ...l, available: avail.get(l.productId)?.available ?? 0 }))
    .filter((l) => l.quantity > l.available);
  if (short.length) {
    throw AppError.conflict('INSUFFICIENT_STOCK', 'Not enough stock to hold', {
      lines: short.map((s) => ({ productId: s.productId, requested: s.quantity, available: s.available })),
    });
  }
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const minutes = input.holdMinutes ?? tenant.reservationHoldMinutes;
  return tx.stockReservation.create({
    data: {
      tenantId,
      locationId: input.locationId,
      sourceType: input.sourceType,
      sourceRef: input.sourceRef,
      state: input.firm ? 'FIRM' : 'HELD',
      expiresAt: input.firm ? null : new Date(Date.now() + minutes * 60_000),
      firmedAt: input.firm ? new Date() : null,
      note: input.note,
      createdBy,
      lines: { create: lines.map((l) => ({ tenantId, productId: l.productId, quantity: l.quantity })) },
    },
    include: INCLUDE,
  });
}

/** Moves a reservation in the caller's transaction; false when it is no longer in a state that allows it. */
export async function moveIn(
  tx: TenantTx,
  id: string,
  to: ReservationState,
  data: { releasedReason?: 'CANCELLED' | 'GATE_FAILED' | 'PAYMENT_TIMEOUT' | 'RECALL' | 'REALLOCATED' } = {},
): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM inventory.stock_reservations WHERE id = ${id}::uuid FOR UPDATE`;
  const r = await tx.stockReservation.findUnique({ where: { id } });
  if (!r || !canMoveReservation(r.state, to)) return false;
  if (to === 'FIRM' && r.state === 'HELD' && r.expiresAt && r.expiresAt <= new Date()) return false;
  const now = new Date();
  await tx.stockReservation.update({
    where: { id },
    data: {
      state: to,
      ...(to === 'FIRM' ? { firmedAt: now, expiresAt: null } : { closedAt: now }),
      ...(to === 'RELEASED' ? { releasedReason: data.releasedReason ?? 'CANCELLED' } : {}),
    },
  });
  return true;
}

/** Staff tied to one branch only touch that branch's reservations. */
function inScope(locationId: string) {
  const ctx = RequestContext.requireTenant();
  if (ctx.locationId && ctx.locationId !== locationId) throw AppError.forbidden('That is another branch’s stock');
}

async function expireDue(tx: TenantTx): Promise<number> {
  return tx.$executeRaw`
    UPDATE inventory.stock_reservations SET state = 'EXPIRED', closed_at = now()
    WHERE state = 'HELD' AND expires_at <= now()`;
}

/** On hand in unexpired batches, what open reservations hold, and the difference. */
export async function availability(
  tx: TenantTx,
  locationId: string,
  productIds: string[],
): Promise<Map<string, AvailabilityRow>> {
  const rows = await tx.$queryRaw<{ product_id: string; on_hand: bigint; reserved: bigint }[]>`
    WITH p AS (SELECT unnest(${productIds}::uuid[]) AS product_id),
    stock AS (
      SELECT l.product_id, SUM(l.quantity) AS q
      FROM stock_levels l JOIN batches b ON b.id = l.batch_id
      WHERE l.location_id = ${locationId}::uuid AND l.product_id = ANY(${productIds}::uuid[])
        AND b.expiry_date >= current_date
      GROUP BY 1),
    held AS (
      SELECT rl.product_id, SUM(rl.quantity) AS q
      FROM inventory.reservation_lines rl JOIN inventory.stock_reservations r ON r.id = rl.reservation_id
      WHERE r.location_id = ${locationId}::uuid AND rl.product_id = ANY(${productIds}::uuid[])
        AND (r.state = 'FIRM' OR (r.state = 'HELD' AND r.expires_at > now()))
      GROUP BY 1)
    SELECT p.product_id::text, COALESCE(stock.q, 0)::bigint AS on_hand, COALESCE(held.q, 0)::bigint AS reserved
    FROM p LEFT JOIN stock USING (product_id) LEFT JOIN held USING (product_id)`;
  return new Map(
    rows.map((r) => {
      const onHand = Number(r.on_hand);
      const reserved = Number(r.reserved);
      return [
        r.product_id,
        { productId: r.product_id, locationId, onHand, reserved, available: availableToSell(onHand, reserved) },
      ];
    }),
  );
}

type Row = {
  id: string;
  locationId: string;
  sourceType: string;
  sourceRef: string;
  state: ReservationState;
  expiresAt: Date | null;
  releasedReason: string | null;
  note: string | null;
  createdAt: Date;
  location: { name: string };
  lines: { productId: string; quantity: number; product: { name: string } }[];
};

const dto = (r: Row): ReservationDto => ({
  id: r.id,
  locationId: r.locationId,
  locationName: r.location.name,
  sourceType: r.sourceType,
  sourceRef: r.sourceRef,
  state: r.state,
  expiresAt: r.expiresAt?.toISOString() ?? null,
  releasedReason: r.releasedReason,
  note: r.note,
  createdAt: r.createdAt.toISOString(),
  lines: r.lines.map((l) => ({ productId: l.productId, productName: l.product.name, quantity: l.quantity })),
});
