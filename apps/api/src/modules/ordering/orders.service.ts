import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type {
  AdvanceOrder,
  OrderDto,
  OrderStatusCode,
  PaymentIntentDto,
  PlaceOrder,
  QuoteLine,
  RxQueueItem,
  ShopQuote,
  ShopQuoteRequest,
} from '@pharmaplex/contracts';
import { advanceOrderSchema, holdStockSchema, placeOrderSchema } from '@pharmaplex/contracts';
import type { Prisma, TenantTx } from '@pharmaplex/db';
import {
  distanceKm,
  type DrugClass,
  InsufficientStockError,
  isListed,
  pickFefo,
  type RxMode,
  rxGate,
  rxRequirement,
  vatOn,
} from '@pharmaplex/domain';
import { uuidv7 } from '@pharmaplex/platform';
import { AppError } from '../../platform/http/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { applyMovement } from '../../stock/ledger';
import { toIsoDate } from '../../stock/lagos-date';
import { channelPrices } from '../commerce/catalogue.service';
import { availability, holdIn, moveIn } from '../commerce/reservations.service';
import { NotifyService } from '../integrations/notify.service';
import { PaymentsService } from '../integrations/payments.service';

const INCLUDE = {
  location: true,
  customer: true,
  lines: { include: { review: true }, orderBy: { productName: 'asc' } },
  history: { orderBy: { at: 'asc' } },
} as const satisfies Prisma.OrderInclude;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof INCLUDE }>;

/** Where staff may move an order, and which moves send the stock out of the branch. */
const NEXT: Partial<Record<OrderStatusCode, { to: OrderStatusCode[] }>> = {
  CONFIRMED: { to: ['PICKING', 'READY'] },
  PICKING: { to: ['READY'] },
  READY: { to: ['OUT_FOR_DELIVERY', 'COMPLETED'] },
  OUT_FOR_DELIVERY: { to: ['COMPLETED'] },
};
const CANCELLABLE_BY_STAFF: OrderStatusCode[] = ['PENDING_PAYMENT', 'PENDING_RX', 'CONFIRMED', 'PICKING', 'READY'];
const CANCELLABLE_BY_CUSTOMER: OrderStatusCode[] = ['PENDING_PAYMENT', 'PENDING_RX', 'CONFIRMED'];

const SMS: Partial<
  Record<OrderStatusCode, (o: { number: string; fulfilment: string; location: { name: string } }) => string>
> = {
  CONFIRMED: (o) => `Your order ${o.number} is confirmed. We will tell you when it is ready.`,
  READY: (o) =>
    o.fulfilment === 'PICKUP'
      ? `Your order ${o.number} is ready to collect at ${o.location.name}.`
      : `Your order ${o.number} is packed and will leave soon.`,
  OUT_FOR_DELIVERY: (o) => `Your order ${o.number} is on its way.`,
  REJECTED: (o) => `We could not accept the prescription for order ${o.number}. The pharmacy will contact you.`,
  CANCELLED: (o) => `Your order ${o.number} was cancelled.`,
};

/**
 * Online orders (P6, ADR 0015). Placement prices the basket on the retail
 * list, checks prescriptions with the company's online mode, picks one branch
 * (the chosen one, or the nearest that has everything: retail orders are not
 * split), holds the stock and starts the payment. The stock leaves the
 * ledger when the order leaves the branch.
 *
 * Methods take the tenant explicitly: the shop has no signed-in staff member.
 */
@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly log = new Logger('Orders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    this.payments.onSucceeded((tenantId, intent) => this.paid(tenantId, intent));
  }

  // Quote and placement

  quote(tenantId: string, customerId: string, q: ShopQuoteRequest): Promise<ShopQuote> {
    return this.prisma.withTenant(tenantId, async (tx) => (await this.price(tx, tenantId, customerId, q)).quote);
  }

  async place(tenantId: string, customerId: string, raw: PlaceOrder): Promise<OrderDto> {
    const input = placeOrderSchema.parse(raw);
    const placed = await this.prisma.withTenant(tenantId, async (tx) => {
      const { quote, tenant, products, address } = await this.price(tx, tenantId, customerId, input);
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
      const account = await tx.paymentProviderAccount.findFirst({
        where: { id: input.paymentAccountId, active: true },
      });
      if (!account) throw AppError.badRequest('Choose a way to pay');
      if (account.provider !== 'MANUAL' && !customer.email) {
        throw AppError.badRequest('Add your email address to pay online: the payment page sends the receipt there');
      }

      // Prescriptions: only the shopper's own uploads count.
      const uploadIds = Object.values(input.prescriptions);
      const uploads = uploadIds.length
        ? await tx.prescriptionUpload.findMany({ where: { id: { in: uploadIds }, customerId }, select: { id: true } })
        : [];
      const owned = new Set(uploads.map((u) => u.id));
      const mode = tenant.onlineRxMode as RxMode;
      const gate = rxGate(
        quote.lines.map((l) => ({
          drugClass: l.drugClass as DrugClass,
          attached: owned.has(input.prescriptions[l.productId] ?? ''),
          bypassReason: input.bypassReasons[l.productId] ?? null,
        })),
        mode,
      );
      if (gate.state === 'BLOCKED') {
        throw new AppError('RX_REQUIRED', 422, 'Attach a prescription for the marked items', {
          productIds: gate.lines.map((i) => quote.lines[i]!.productId),
        });
      }
      const timingOf = (l: QuoteLine) =>
        l.rxRequirement === 'APPROVED_BEFORE_DISPATCH'
          ? 'BEFORE_DISPATCH'
          : l.rxRequirement === 'NONE'
            ? null
            : 'AFTER_DISPATCH';
      const rxState = quote.lines.some((l) => timingOf(l) === 'BEFORE_DISPATCH')
        ? 'PENDING'
        : quote.lines.some((l) => timingOf(l) === 'AFTER_DISPATCH')
          ? 'REVIEW_AFTER'
          : 'NONE';

      const id = uuidv7();
      const number = await nextNumber(tx, tenantId);
      const reservation = await holdIn(
        tx,
        tenantId,
        holdStockSchema.parse({
          locationId: quote.location.id,
          sourceType: 'ORDER',
          sourceRef: number,
          lines: quote.lines.map((l) => ({
            productId: l.productId,
            quantity: l.packs * products.get(l.productId)!.packSize,
          })),
        }),
        null,
      );
      await tx.order.create({
        data: {
          id,
          tenantId,
          number,
          channel: 'RETAIL',
          customerId,
          status: 'PENDING_PAYMENT',
          fulfilment: input.fulfilment,
          locationId: quote.location.id,
          addressId: address?.id ?? null,
          address: address ? (addressSnapshot(address) as Prisma.InputJsonValue) : undefined,
          subtotalKobo: BigInt(quote.subtotalKobo),
          taxKobo: BigInt(quote.taxKobo),
          deliveryFeeKobo: BigInt(quote.deliveryFeeKobo),
          totalKobo: BigInt(quote.totalKobo),
          currency: tenant.currency,
          rxMode: mode,
          rxState,
          paymentAccountId: account.id,
          reservationId: reservation.id,
          customerNote: input.note,
        },
      });
      for (const l of quote.lines) {
        const lineId = uuidv7();
        await tx.orderLine.create({
          data: {
            id: lineId,
            tenantId,
            orderId: id,
            productId: l.productId,
            productName: l.name,
            packs: l.packs,
            quantity: l.packs * products.get(l.productId)!.packSize,
            unitPriceKobo: BigInt(l.unitPriceKobo),
            amountKobo: BigInt(l.amountKobo),
            taxKobo: BigInt(l.taxKobo),
            priceSource: products.get(l.productId)!.priceSource,
            drugClass: l.drugClass,
            rxRequirement: l.rxRequirement,
            bypassReason: l.rxRequirement === 'NONE' ? null : (input.bypassReasons[l.productId] ?? null),
          },
        });
        const timing = timingOf(l);
        if (timing) {
          const upload = input.prescriptions[l.productId];
          await tx.prescriptionReview.create({
            data: {
              id: uuidv7(),
              tenantId,
              orderId: id,
              orderLineId: lineId,
              uploadId: upload && owned.has(upload) ? upload : null,
              timing,
            },
          });
        }
      }
      await history(tx, tenantId, id, 'PENDING_PAYMENT', null, null);
      return { id, number, account, customer, total: quote.totalKobo };
    });

    // The payment starts once the order exists; if the gateway refuses, the order is cancelled.
    try {
      const intent = await this.payments.create(tenantId, {
        purpose: 'ORDER',
        sourceRef: placed.number,
        amountKobo: placed.total,
        customerEmail:
          placed.customer.email ?? `${placed.customer.phone.replace(/\D/g, '')}@customers.pharmaplex.invalid`,
        customerPhone: placed.customer.phone,
        customerName: placed.customer.fullName,
        returnUrl: input.returnUrl.replace('{order}', placed.id),
        providerAccountId: placed.account.id,
      });
      await this.prisma.withTenant(tenantId, (tx) =>
        tx.order.update({ where: { id: placed.id }, data: { paymentIntentId: intent.id } }),
      );
      // Bank transfer and pay on delivery: nothing to wait for; the order goes on and is paid at hand-over.
      if (placed.account.provider === 'MANUAL') await this.accept(tenantId, placed.id, false);
    } catch (e) {
      await this.cancelIn(tenantId, placed.id, 'The payment could not start', null, 'PAYMENT_TIMEOUT');
      throw e;
    }
    return this.get(tenantId, placed.id);
  }

  /** A payment succeeded: confirm the order, or mark the money for refund if the order has gone. */
  private async paid(tenantId: string, intent: PaymentIntentDto) {
    if (intent.purpose !== 'ORDER') return;
    const order = await this.prisma.withTenant(tenantId, (tx) =>
      tx.order.findFirst({ where: { paymentIntentId: intent.id } }),
    );
    if (!order) return;
    if (order.status === 'PENDING_PAYMENT') {
      await this.accept(tenantId, order.id, true);
      return;
    }
    await this.prisma.withTenant(tenantId, (tx) =>
      tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: ['CANCELLED', 'REJECTED'].includes(order.status) ? 'REFUND_DUE' : 'PAID',
          paidAt: new Date(),
          version: { increment: 1 },
        },
      }),
    );
  }

  /** The order goes on: its stock is held for good, and it waits for the pharmacist or the branch. */
  private async accept(tenantId: string, orderId: string, paid: boolean) {
    const order = await this.prisma.withTenant(tenantId, async (tx) => {
      const o = await lockOrder(tx, orderId);
      if (o.status !== 'PENDING_PAYMENT') return null;
      let note: string | null = null;
      if (o.reservationId && !(await moveIn(tx, o.reservationId, 'FIRM'))) {
        // The hold ran out before the money arrived: hold the stock again if it is still there.
        try {
          const lines = await tx.orderLine.findMany({ where: { orderId } });
          const r = await holdIn(
            tx,
            tenantId,
            holdStockSchema.parse({
              locationId: o.locationId,
              sourceType: 'ORDER',
              sourceRef: o.number,
              firm: true,
              lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
            }),
            null,
          );
          await tx.order.update({ where: { id: orderId }, data: { reservationId: r.id } });
        } catch {
          note = 'Paid after the stock hold ran out, and the stock is no longer there: restock or refund';
        }
      }
      const status: OrderStatusCode = o.rxState === 'PENDING' ? 'PENDING_RX' : 'CONFIRMED';
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          status,
          ...(paid ? { paymentStatus: 'PAID', paidAt: new Date() } : {}),
          ...(note ? { staffNote: note } : {}),
          version: { increment: 1 },
        },
        include: INCLUDE,
      });
      await history(tx, tenantId, orderId, status, paid ? 'Paid' : 'Pay on delivery or by transfer', null);
      return updated;
    });
    if (order?.status === 'CONFIRMED') await this.sms(tenantId, order, 'CONFIRMED');
  }

  // Reading

  get(tenantId: string, id: string, scope?: { customerId?: string; locationId?: string | null }): Promise<OrderDto> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const o = await tx.order.findUnique({ where: { id }, include: INCLUDE });
      if (
        !o ||
        (scope?.customerId && o.customerId !== scope.customerId) ||
        (scope?.locationId && o.locationId !== scope.locationId)
      ) {
        throw AppError.notFound('Order not found');
      }
      return dto(tx, o);
    });
  }

  async list(
    tenantId: string,
    filter: { customerId?: string; locationId?: string | null; status?: OrderStatusCode[] },
  ): Promise<OrderDto[]> {
    await this.sweep(tenantId);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.order.findMany({
        where: {
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.locationId ? { locationId: filter.locationId } : {}),
          ...(filter.status?.length ? { status: { in: filter.status } } : {}),
        },
        orderBy: { placedAt: 'desc' },
        take: 200,
        include: INCLUDE,
      });
      return Promise.all(rows.map((r) => dto(tx, r)));
    });
  }

  /** Unpaid orders whose stock hold has run out are cancelled. */
  async sweep(tenantId: string): Promise<number> {
    const due = await this.prisma.withTenant(
      tenantId,
      (tx) =>
        tx.$queryRaw<{ id: string }[]>`
        SELECT o.id FROM ordering.orders o
        JOIN inventory.stock_reservations r ON r.id = o.reservation_id
        WHERE o.status = 'PENDING_PAYMENT'
          AND (r.state = 'EXPIRED' OR (r.state = 'HELD' AND r.expires_at <= now()))`,
    );
    for (const d of due) await this.cancelIn(tenantId, d.id, 'Not paid in time', null, 'PAYMENT_TIMEOUT');
    return due.length;
  }

  // Staff and customer actions

  async advance(tenantId: string, id: string, raw: AdvanceOrder, staff: { userId: string; locationId: string | null }) {
    const input = advanceOrderSchema.parse(raw);
    const order = await this.prisma.withTenant(tenantId, async (tx) => {
      const o = await lockOrder(tx, id);
      if (staff.locationId && o.locationId !== staff.locationId) throw AppError.notFound('Order not found');
      if (!NEXT[o.status]?.to.includes(input.to)) {
        throw AppError.conflict(
          'ORDER_STATE',
          `An order that is ${label(o.status)} cannot be marked ${label(input.to)}`,
        );
      }
      if (input.to === 'OUT_FOR_DELIVERY' && o.fulfilment !== 'DELIVERY') {
        throw AppError.badRequest('This order is collected from the branch');
      }
      if (input.to === 'COMPLETED' && o.status === 'READY' && o.fulfilment === 'DELIVERY') {
        throw AppError.badRequest('Send it out for delivery first');
      }
      // The stock leaves the ledger when the order leaves the branch.
      const leaves = input.to === 'OUT_FOR_DELIVERY' || (input.to === 'COMPLETED' && o.status === 'READY');
      if (leaves) await consume(tx, tenantId, o, staff.userId);
      const updated = await tx.order.update({
        where: { id },
        data: {
          status: input.to,
          ...(input.to === 'COMPLETED' ? { completedAt: new Date() } : {}),
          version: { increment: 1 },
        },
        include: INCLUDE,
      });
      await history(tx, tenantId, id, input.to, input.note, staff.userId);
      return updated;
    });
    // Pay on delivery: the money changed hands at the door.
    if (order.status === 'COMPLETED' && order.paymentStatus === 'UNPAID' && order.paymentIntentId) {
      const account = await this.prisma.withTenant(tenantId, (tx) =>
        tx.paymentProviderAccount.findUnique({ where: { id: order.paymentAccountId! } }),
      );
      if (account?.provider === 'MANUAL') await this.payments.markPaid(tenantId, order.paymentIntentId);
    }
    await this.sms(tenantId, order, order.status);
    return this.get(tenantId, id);
  }

  async cancel(
    tenantId: string,
    id: string,
    reason: string,
    by: { userId: string | null; locationId?: string | null; customerId?: string },
  ): Promise<OrderDto> {
    const o = await this.prisma.withTenant(tenantId, (tx) => tx.order.findUnique({ where: { id } }));
    if (!o || (by.customerId && o.customerId !== by.customerId) || (by.locationId && o.locationId !== by.locationId)) {
      throw AppError.notFound('Order not found');
    }
    const allowed = by.customerId ? CANCELLABLE_BY_CUSTOMER : CANCELLABLE_BY_STAFF;
    if (!allowed.includes(o.status)) {
      throw AppError.conflict('ORDER_STATE', `An order that is ${label(o.status)} can no longer be cancelled here`);
    }
    await this.cancelIn(tenantId, id, reason, by.userId, 'CANCELLED');
    return this.get(tenantId, id);
  }

  private async cancelIn(
    tenantId: string,
    id: string,
    reason: string,
    userId: string | null,
    release: 'CANCELLED' | 'PAYMENT_TIMEOUT' | 'GATE_FAILED',
    status: 'CANCELLED' | 'REJECTED' = 'CANCELLED',
  ) {
    const order = await this.prisma.withTenant(tenantId, async (tx) => {
      const o = await lockOrder(tx, id);
      if (['COMPLETED', 'CANCELLED', 'REJECTED', 'OUT_FOR_DELIVERY'].includes(o.status)) return null;
      if (o.reservationId) await moveIn(tx, o.reservationId, 'RELEASED', { releasedReason: release });
      const updated = await tx.order.update({
        where: { id },
        data: {
          status,
          cancelReason: reason,
          paymentStatus: o.paymentStatus === 'PAID' ? 'REFUND_DUE' : o.paymentStatus,
          version: { increment: 1 },
        },
        include: INCLUDE,
      });
      await history(tx, tenantId, id, status, reason, userId);
      return updated;
    });
    if (order && release !== 'PAYMENT_TIMEOUT') await this.sms(tenantId, order, status);
  }

  /** The shopper came back from the payment page: ask the gateway now rather than wait for its webhook. */
  async checkPayment(tenantId: string, id: string, customerId: string): Promise<OrderDto> {
    const o = await this.get(tenantId, id, { customerId });
    const intentId = await this.prisma.withTenant(
      tenantId,
      async (tx) => (await tx.order.findUnique({ where: { id } }))?.paymentIntentId,
    );
    if (o.status === 'PENDING_PAYMENT' && intentId) {
      try {
        await this.payments.verify(tenantId, intentId);
      } catch (e) {
        this.log.warn(`Payment check for ${o.number}: ${e instanceof Error ? e.message : e}`);
      }
    }
    return this.get(tenantId, id, { customerId });
  }

  // Prescription reviews

  rxQueue(tenantId: string, locationId: string | null): Promise<RxQueueItem[]> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.prescriptionReview.findMany({
        where: {
          status: 'PENDING',
          order: { status: { notIn: ['CANCELLED', 'REJECTED'] }, ...(locationId ? { locationId } : {}) },
        },
        include: { order: { include: { customer: true } }, line: true },
        orderBy: [{ timing: 'desc' }, { createdAt: 'asc' }],
      });
      return rows.map((r) => ({
        reviewId: r.id,
        orderId: r.orderId,
        orderNumber: r.order.number,
        orderStatus: r.order.status,
        timing: r.timing as RxQueueItem['timing'],
        product: r.line.productName,
        drugClass: r.line.drugClass,
        packs: r.line.packs,
        customer: { name: r.order.customer.fullName, phone: r.order.customer.phone },
        uploadId: r.uploadId,
        bypassReason: r.line.bypassReason,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async decide(
    tenantId: string,
    reviewId: string,
    approve: boolean,
    note: string | null,
    staff: { userId: string; locationId: string | null },
  ): Promise<OrderDto> {
    const outcome = await this.prisma.withTenant(tenantId, async (tx) => {
      const review = await tx.prescriptionReview.findUnique({ where: { id: reviewId }, include: { order: true } });
      if (!review || (staff.locationId && review.order.locationId !== staff.locationId))
        throw AppError.notFound('Review not found');
      if (review.status !== 'PENDING')
        throw AppError.conflict('REVIEW_DONE', 'This prescription has already been reviewed');
      if (!approve && !note) throw AppError.badRequest('Say why the prescription is not accepted');
      await tx.prescriptionReview.update({
        where: { id: reviewId },
        data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: staff.userId, decidedAt: new Date(), note },
      });
      const o = await lockOrder(tx, review.orderId);
      const left = await tx.prescriptionReview.findMany({ where: { orderId: o.id, status: 'PENDING' } });
      if (!approve) {
        if (review.timing === 'BEFORE_DISPATCH') return { reject: o.id, note };
        await tx.order.update({
          where: { id: o.id },
          data: {
            rxState: 'REJECTED',
            staffNote: `Prescription not accepted after dispatch (${note}): follow up with the customer`,
            version: { increment: 1 },
          },
        });
        return { orderId: o.id };
      }
      const rxState = left.some((r) => r.timing === 'BEFORE_DISPATCH')
        ? 'PENDING'
        : left.length
          ? 'REVIEW_AFTER'
          : 'APPROVED';
      const confirm = o.status === 'PENDING_RX' && rxState !== 'PENDING';
      await tx.order.update({
        where: { id: o.id },
        data: {
          rxState: o.rxState === 'REJECTED' ? 'REJECTED' : rxState,
          ...(confirm ? { status: 'CONFIRMED' } : {}),
          version: { increment: 1 },
        },
      });
      if (confirm) await history(tx, tenantId, o.id, 'CONFIRMED', 'Prescription approved', staff.userId);
      return { orderId: o.id, confirmed: confirm };
    });
    if ('reject' in outcome && outcome.reject) {
      await this.prisma.withTenant(tenantId, (tx) =>
        tx.order.update({ where: { id: outcome.reject }, data: { rxState: 'REJECTED' } }),
      );
      await this.cancelIn(
        tenantId,
        outcome.reject,
        `Prescription not accepted: ${outcome.note}`,
        staff.userId,
        'GATE_FAILED',
        'REJECTED',
      );
      return this.get(tenantId, outcome.reject);
    }
    const order = await this.get(tenantId, outcome.orderId!);
    if ('confirmed' in outcome && outcome.confirmed) {
      const row = await this.prisma.withTenant(tenantId, (tx) =>
        tx.order.findUniqueOrThrow({ where: { id: order.id }, include: INCLUDE }),
      );
      await this.sms(tenantId, row, 'CONFIRMED');
    }
    return order;
  }

  prescriptionFile(tenantId: string, uploadId: string, locationId: string | null) {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const upload = await tx.prescriptionUpload.findUnique({
        where: { id: uploadId },
        include: { reviews: { include: { order: true } } },
      });
      if (!upload || (locationId && !upload.reviews.some((r) => r.order.locationId === locationId))) {
        throw AppError.notFound('Prescription not found');
      }
      return { mime: upload.mime, data: Buffer.from(upload.data) };
    });
  }

  // Helpers

  private async price(tx: TenantTx, tenantId: string, customerId: string, q: ShopQuoteRequest) {
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const ids = q.lines.map((l) => l.productId);
    const rows = await tx.product.findMany({ where: { id: { in: ids } } });
    const unlisted = q.lines.filter((l) => {
      const p = rows.find((r) => r.id === l.productId);
      return !p || !isListed(p, 'RETAIL');
    });
    if (unlisted.length) {
      throw AppError.conflict('NOT_AVAILABLE_ONLINE', 'Some items are no longer sold online', {
        productIds: unlisted.map((l) => l.productId),
      });
    }
    const prices = new Map((await channelPrices(tx, 'RETAIL', ids)).map((p) => [p.productId, p]));
    const products = new Map(
      rows.map((p) => [p.id, { packSize: Math.max(p.packSize, 1), priceSource: prices.get(p.id)!.source }]),
    );
    const lines: QuoteLine[] = q.lines.map((l) => {
      const p = rows.find((r) => r.id === l.productId)!;
      const unit = BigInt(prices.get(p.id)!.packPriceKobo);
      const amount = unit * BigInt(l.packs);
      const tax = p.vatExempt ? 0n : vatOn(amount, BigInt(tenant.taxRateBps));
      return {
        productId: p.id,
        name: p.name,
        packs: l.packs,
        unitPriceKobo: unit.toString(),
        amountKobo: amount.toString(),
        taxKobo: tax.toString(),
        drugClass: p.drugClass,
        rxRequirement: rxRequirement(p.drugClass, tenant.onlineRxMode),
      };
    });
    const units = q.lines.map((l) => ({
      productId: l.productId,
      quantity: l.packs * products.get(l.productId)!.packSize,
    }));

    // One branch fills the whole order.
    let address: Awaited<ReturnType<typeof tx.address.findFirst>> = null;
    let location: { id: string; name: string; distanceKm: number | null };
    if (q.fulfilment === 'PICKUP') {
      const branch = await tx.location.findFirst({ where: { id: q.locationId, kind: 'BRANCH', active: true } });
      if (!branch) throw AppError.badRequest('Choose a branch to collect from');
      const short = await shortAt(tx, branch.id, units);
      if (short.length) {
        throw AppError.conflict('INSUFFICIENT_STOCK', `${branch.name} does not have everything in your cart`, {
          productIds: short,
        });
      }
      location = { id: branch.id, name: branch.name, distanceKm: null };
    } else {
      address = await tx.address.findFirst({
        where: { id: q.addressId, ownerType: 'CUSTOMER', ownerId: customerId, active: true },
      });
      if (!address) throw AppError.badRequest('Choose a delivery address');
      const from =
        address.geoLat && address.geoLng ? { lat: address.geoLat.toNumber(), lng: address.geoLng.toNumber() } : null;
      const branches = (
        await tx.location.findMany({ where: { kind: 'BRANCH', active: true }, orderBy: { name: 'asc' } })
      )
        .map((b) => ({
          b,
          km:
            from && b.geoLat && b.geoLng
              ? distanceKm(from, { lat: b.geoLat.toNumber(), lng: b.geoLng.toNumber() })
              : null,
        }))
        .sort((x, y) => (x.km ?? Infinity) - (y.km ?? Infinity));
      const found = await firstWithAll(tx, branches, units);
      if (!found) {
        throw AppError.conflict(
          'NO_SINGLE_BRANCH',
          'No single branch has everything in your cart right now. Remove an item or choose fewer packs',
        );
      }
      location = {
        id: found.b.id,
        name: found.b.name,
        distanceKm: found.km == null ? null : Math.round(found.km * 10) / 10,
      };
    }
    const subtotal = lines.reduce((s, l) => s + BigInt(l.amountKobo), 0n);
    const tax = lines.reduce((s, l) => s + BigInt(l.taxKobo), 0n);
    const quote: ShopQuote = {
      lines,
      subtotalKobo: subtotal.toString(),
      taxKobo: tax.toString(),
      deliveryFeeKobo: '0',
      totalKobo: (subtotal + tax).toString(),
      location,
    };
    return { quote, tenant, products, address };
  }

  private async sms(tenantId: string, o: OrderRow, status: OrderStatusCode) {
    const text = SMS[status]?.(o);
    if (!text) return;
    try {
      await this.notify.sendSms(tenantId, o.customer.phone, text, { templateKey: `order.${status.toLowerCase()}` });
    } catch (e) {
      this.log.warn(`SMS for ${o.number}: ${e instanceof Error ? e.message : e}`);
    }
  }
}

const label = (s: string) => s.toLowerCase().replace(/_/g, ' ');

async function lockOrder(tx: TenantTx, id: string) {
  await tx.$queryRaw`SELECT id FROM ordering.orders WHERE id = ${id}::uuid FOR UPDATE`;
  const o = await tx.order.findUnique({ where: { id } });
  if (!o) throw AppError.notFound('Order not found');
  return o;
}

async function nextNumber(tx: TenantTx, tenantId: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const [row] = await tx.$queryRaw<{ n: number }[]>`
    INSERT INTO ordering.order_number_series (tenant_id, year, next_no) VALUES (${tenantId}::uuid, ${year}, 2)
    ON CONFLICT (tenant_id, year) DO UPDATE SET next_no = ordering.order_number_series.next_no + 1
    RETURNING next_no - 1 AS n`;
  return `W-${year}-${String(row!.n).padStart(6, '0')}`;
}

function history(
  tx: TenantTx,
  tenantId: string,
  orderId: string,
  status: OrderStatusCode,
  note: string | null,
  by: string | null,
) {
  return tx.orderStatusHistory.create({ data: { id: uuidv7(), tenantId, orderId, status, note, byUserId: by } });
}

async function shortAt(tx: TenantTx, locationId: string, units: { productId: string; quantity: number }[]) {
  const avail = await availability(
    tx,
    locationId,
    units.map((u) => u.productId),
  );
  return units.filter((u) => (avail.get(u.productId)?.available ?? 0) < u.quantity).map((u) => u.productId);
}

async function firstWithAll<T extends { b: { id: string } }>(
  tx: TenantTx,
  branches: T[],
  units: { productId: string; quantity: number }[],
): Promise<T | null> {
  for (const c of branches) if ((await shortAt(tx, c.b.id, units)).length === 0) return c;
  return null;
}

/** Takes each line's stock from the branch, earliest expiry first, and closes the reservation. */
async function consume(
  tx: TenantTx,
  tenantId: string,
  o: { id: string; locationId: string; reservationId: string | null },
  userId: string,
) {
  const today = toIsoDate(new Date());
  const lines = await tx.orderLine.findMany({ where: { orderId: o.id } });
  for (const line of lines) {
    const rows = await tx.$queryRaw<{ batch_id: string; batch_number: string; expiry_date: Date; quantity: number }[]>`
      SELECT l.batch_id, b.batch_number, b.expiry_date, l.quantity
      FROM stock_levels l JOIN batches b ON b.id = l.batch_id
      WHERE l.location_id = ${o.locationId}::uuid AND l.product_id = ${line.productId}::uuid AND l.quantity > 0
      FOR UPDATE OF l`;
    let picks;
    try {
      picks = pickFefo(
        rows.map((r) => ({
          batchId: r.batch_id,
          batchNumber: r.batch_number,
          expiryDate: toIsoDate(r.expiry_date),
          available: r.quantity,
        })),
        line.quantity,
        today,
      );
    } catch (e) {
      if (e instanceof InsufficientStockError) {
        throw AppError.conflict(
          'INSUFFICIENT_STOCK',
          `Only ${e.available} units of ${line.productName} are on the shelf`,
        );
      }
      throw e;
    }
    for (const p of picks) {
      await applyMovement(tx, {
        tenantId,
        productId: line.productId,
        batchId: p.batchId,
        locationId: o.locationId,
        kind: 'ONLINE_SALE',
        quantity: -p.quantity,
        userId,
        reference: o.id,
        reason: 'Online order',
      });
    }
  }
  if (o.reservationId) await moveIn(tx, o.reservationId, 'CONSUMED');
}

function addressSnapshot(a: {
  label: string | null;
  line1: string;
  line2: string | null;
  area: string | null;
  lga: string | null;
  state: string;
  landmark: string | null;
  contactName: string | null;
  contactPhone: string | null;
  geoLat: { toNumber(): number } | null;
  geoLng: { toNumber(): number } | null;
}) {
  return {
    label: a.label,
    line1: a.line1,
    line2: a.line2,
    area: a.area,
    lga: a.lga,
    state: a.state,
    landmark: a.landmark,
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    geoLat: a.geoLat?.toNumber() ?? null,
    geoLng: a.geoLng?.toNumber() ?? null,
  };
}

async function dto(tx: TenantTx, o: OrderRow): Promise<OrderDto> {
  const [account, intent] = await Promise.all([
    o.paymentAccountId ? tx.paymentProviderAccount.findUnique({ where: { id: o.paymentAccountId } }) : null,
    o.paymentIntentId ? tx.paymentIntent.findUnique({ where: { id: o.paymentIntentId } }) : null,
  ]);
  const settings = (account?.settings ?? {}) as Record<string, string>;
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    fulfilment: o.fulfilment as OrderDto['fulfilment'],
    location: { id: o.location.id, name: o.location.name, address: o.location.address, phone: o.location.phone },
    address: (o.address ?? null) as Record<string, unknown> | null,
    customer: { id: o.customer.id, name: o.customer.fullName, phone: o.customer.phone },
    lines: o.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      name: l.productName,
      packs: l.packs,
      quantity: l.quantity,
      unitPriceKobo: l.unitPriceKobo.toString(),
      amountKobo: l.amountKobo.toString(),
      taxKobo: l.taxKobo.toString(),
      drugClass: l.drugClass,
      rxRequirement: l.rxRequirement as OrderDto['lines'][number]['rxRequirement'],
      bypassReason: l.bypassReason,
      review: l.review
        ? {
            id: l.review.id,
            timing: l.review.timing,
            status: l.review.status,
            note: l.review.note,
            uploadId: l.review.uploadId,
          }
        : null,
    })),
    subtotalKobo: o.subtotalKobo.toString(),
    taxKobo: o.taxKobo.toString(),
    deliveryFeeKobo: o.deliveryFeeKobo.toString(),
    totalKobo: o.totalKobo.toString(),
    currency: o.currency,
    rxState: o.rxState,
    paymentStatus: o.paymentStatus,
    payment: account
      ? {
          provider: account.provider,
          label: account.displayName,
          instructions: account.provider === 'MANUAL' ? (settings.instructions ?? null) : null,
          checkoutUrl: o.status === 'PENDING_PAYMENT' ? (intent?.checkoutUrl ?? null) : null,
        }
      : null,
    note: o.customerNote,
    staffNote: o.staffNote,
    cancelReason: o.cancelReason,
    placedAt: o.placedAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    history: o.history.map((h) => ({ status: h.status, note: h.note, at: h.at.toISOString() })),
  };
}
